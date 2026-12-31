import { invokeTool, ToolRefused } from '$lib/public-api-call';
import {
	companyDirectory,
	companySettings,
	everyLeaveOfTheCompany,
	leaveOf,
	myLeaveBalance,
	timeZoneOfPerson,
	type RecordLeave,
	type RecordLeaveBalance,
	type RecordLeaveList
} from './attendance-record';
import type {
	EmployeeLeaveErrorCode,
	EmployeeLeavePayload,
	EmployeeLeavePreview,
	EmployeeLeavePreviewRequest,
	EmployeeLeaveRequest,
	EmployeeLeaveStatus,
	EmployeeLeaveSubmission,
	EmployeeLeaveSummary,
	EmployeeLeaveUnit
} from '../../routes/attendance/leave/employee-leave-types';
import type {
	LeaveApprovalDecision,
	LeaveApprovalInbox,
	LeaveApprovalRequest
} from '../../routes/attendance/approval/leave-approval-types';
import {
	leaveDisplayRange,
	leavePreviewPeriod,
	leaveTimestampRange,
	partDayConsumed
} from './supabase-leave-range';
import { EmployeeLeaveAPIError } from '../../routes/attendance/leave/employee-leave-api-error';
import { leaveReplacedByPending } from './leave-replaced-by-pending';
import { ownLeaveRequests } from './own-leave-changes';
import type { LeaveWorkingDays } from './leave-working-days';
import {
	supabaseLeaveTypeDirectory,
	withAnnualBalance,
	type LeaveTypeDirectory
} from './supabase-leave-types';

type LeaveStatus = 'requested' | 'approved' | 'rejected';

type MemberDirectory = {
	requesterID: string;
	emailOf: (memberID: string) => string;
	nameOf: (memberID: string) => string;
	timeZoneOf: (memberID: string) => string;
};

export type LeaveRow = {
	id: string;
	member_id: string;
	kind: string;
	is_paid: boolean;
	is_deducted: boolean;
	days: number;
	status: LeaveStatus;
	starts_at: string;
	ends_at: string;
	note: string | null;
	original_leave_id: string | null;
};

const statusWords: Record<LeaveStatus, EmployeeLeaveStatus> = {
	requested: 'pending',
	approved: 'approved',
	rejected: 'rejected'
};

export function leaveRowOf(taken: RecordLeave): LeaveRow {
	return {
		id: taken.leaveID,
		member_id: taken.personID,
		kind: taken.kindID,
		is_paid: taken.isPaid,
		is_deducted: taken.isDeducted,
		days: taken.days,
		status: taken.status,
		starts_at: taken.startsAt,
		ends_at: taken.endsAt,
		note: taken.note,
		original_leave_id: taken.originalLeaveID ?? null
	};
}

export async function leaveInFull(): Promise<LeaveRow[]> {
	const answered = await everyLeaveOfTheCompany();
	return answered.leave.map(leaveRowOf);
}

export async function supabaseEmployeeLeave(
	showRequests: (requests: EmployeeLeaveRequest[]) => void = () => undefined
): Promise<EmployeeLeavePayload> {
	const leaveTypesRequest = supabaseLeaveTypeDirectory();
	const balanceRequest = myLeaveBalance();
	const ownLeaveRequest = readOwnLeave(leaveTypesRequest).then((requests) => {
		showRequests(requests);
		return requests;
	});
	const [directory, answeredBalance, requests] = await Promise.all([
		leaveTypesRequest,
		balanceRequest,
		ownLeaveRequest
	]);
	const balanceOfMine = answeredBalance.balances[0];
	if (!balanceOfMine) throw new Error('the record answered no balance for the requester');
	const summary = leaveSummaryOf(balanceOfMine);
	return {
		balanceTrackingMode: balanceOfMine.remainingDays === null ? 'unlimited' : 'managed',
		leaveTypes: withAnnualBalance(directory.offered, summary),
		summary,
		requests
	};
}

export function leaveSummaryOf(balance: RecordLeaveBalance | undefined): EmployeeLeaveSummary {
	return {
		usedMilliDays: milliDaysOf(balance?.usedDays),
		reservedMilliDays: milliDaysOf(balance?.reservedDays),
		availableMilliDays: milliDaysOf(balance?.remainingDays)
	};
}

export function milliDaysOf(days: number | null | undefined): number {
	return Math.round((days ?? 0) * 1000);
}

async function readOwnLeave(leaveTypesRequest: Promise<LeaveTypeDirectory>): Promise<EmployeeLeaveRequest[]> {
	const [directory, answeredLeave, members] = await Promise.all([
		leaveTypesRequest,
		leaveOf({}),
		memberDirectory()
	]);
	const timeZone = members.timeZoneOf(members.requesterID);
	const mappedLeave = answeredLeave.leave.map(leaveRowOf)
		.filter((row) => row.member_id === members.requesterID)
		.sort((left, right) => right.starts_at.localeCompare(left.starts_at))
		.map((row) => ({ row, request: employeeLeaveRequestOfRow(row, timeZone, directory.nameOf) }));
	return ownLeaveRequests(mappedLeave, new Date());
}

export async function supabaseLeavePreview(request: EmployeeLeavePreviewRequest): Promise<EmployeeLeavePreview> {
	const startDate = request.startDate;
	const endDate = request.endDate || startDate;
	const period = leavePreviewPeriod(request);
	const { workingDates, excludedDates } =
		request.unit === 'fullDay'
			? await askTheRecord<LeaveWorkingDays>('leave_working_days_get', { from: startDate, to: endDate })
			: { workingDates: [startDate], excludedDates: [] };
	return {
		occurrences: workingDates.map((date) => ({ date, ...period })),
		excludedDates,
		totalDeductionMilliDays: workingDates.length * period.deductionMilliDays
	};
}

// A whole day is named by its dates and the record decides the moments it
// covers; a part of a day is the moments themselves, because no date can say
// which quarter of the day was taken.
export function leaveSpanAsked(
	request: EmployeeLeavePreviewRequest,
	timeZone: string
): { startsAt: string; endsAt: string } {
	if (request.unit === 'fullDay') {
		return { startsAt: request.startDate, endsAt: request.endDate || request.startDate };
	}
	return leaveTimestampRange(request, timeZone);
}

export async function createSupabaseLeaveRequest(request: EmployeeLeaveSubmission): Promise<void> {
	const span = leaveSpanAsked(request, await companyTimeZone());
	await askTheRecord('leave_request', {
		kind: request.leaveTypeID,
		startsAt: span.startsAt,
		endsAt: span.endsAt,
		...partDayConsumed(request),
		note: request.reason,
		...(request.originalRequestID ? { originalLeaveHint: request.originalRequestID } : {})
	});
}

export async function cancelSupabaseLeaveRequest(requestID: string): Promise<void> {
	await askTheRecord('leave_delete', { leaveHint: requestID });
}

export async function supabaseLeaveApprovalInbox(): Promise<LeaveApprovalInbox> {
	const [directory, answered, members] = await Promise.all([
		supabaseLeaveTypeDirectory(),
		leaveOf({ scope: 'all', status: 'requested' }),
		memberDirectory()
	]);
	const rows = answered.leave.map(leaveRowOf)
		.filter((row) => row.status === 'requested')
		.sort((left, right) => left.starts_at.localeCompare(right.starts_at));

	const replaced = await leaveReplacedByPending(rows, async () =>
		(await leaveOf({ scope: 'all', status: 'approved' })).leave.map(leaveRowOf)
	);
	const pending = rows.map((row) => approvalOf(row, members, directory, replaced.get(row.original_leave_id ?? '')));
	return { pendingCount: pending.length, pending };
}

export async function decideSupabaseLeave(
	requestID: string,
	decision: LeaveApprovalDecision
): Promise<LeaveApprovalRequest> {
	const decided = await askTheRecord<RecordLeave>('leave_decide', {
		leaveHint: requestID,
		decision: decision.action === 'approve' ? 'approved' : 'rejected'
	});
	return approvalOf(leaveRowOf(decided), await memberDirectory(), await supabaseLeaveTypeDirectory());
}

export function employeeLeaveRequestOfRow(
	row: LeaveRow,
	timeZone: string,
	nameOf: (leaveTypeID: string) => string
): EmployeeLeaveRequest {
	const status = statusWords[row.status];
	const range = leaveDisplayRange(row.starts_at, row.ends_at, row.days, timeZone);
	return {
		id: row.id,
		leaveTypeID: row.kind,
		leaveTypeName: nameOf(row.kind),
		status,
		unit: unitOf(row.days),
		...range,
		deductionMilliDays: Math.round(row.days * 1000),
		reason: row.note ?? '',
		canCancel: status === 'pending',
		createdAt: row.starts_at
	};
}

function approvalOf(
	row: LeaveRow,
	members: MemberDirectory,
	directory: LeaveTypeDirectory,
	original?: LeaveRow
): LeaveApprovalRequest {
	const timeZone = members.timeZoneOf(row.member_id);
	const replaced = original ? leaveDisplayRange(original.starts_at, original.ends_at, original.days, timeZone) : null;
	return {
		id: row.id,
		employeeEmail: members.emailOf(row.member_id),
		employeeName: members.nameOf(row.member_id),
		leaveTypeID: row.kind,
		leaveTypeName: directory.nameOf(row.kind),
		balanceMode: directory.ownsAnnualBalance(row.kind) ? 'annual' : 'none',
		status: statusWords[row.status],
		unit: unitOf(row.days),
		...leaveDisplayRange(row.starts_at, row.ends_at, row.days, timeZone),
		deductionMilliDays: Math.round(row.days * 1000),
		reason: row.note ?? '',
		createdAt: row.starts_at,
		updatedAt: row.starts_at,
		...(replaced ? { replaces: { startDate: replaced.startDate, endDate: replaced.endDate } } : {})
	};
}

function unitOf(days: number): EmployeeLeaveUnit {
	if (days <= 0.25) return 'quarterDay';
	if (days <= 0.5) return 'halfDay';
	return 'fullDay';
}

async function companyTimeZone(): Promise<string> {
	return (await companySettings()).timeZone;
}

async function memberDirectory(): Promise<MemberDirectory> {
	const [companyZone, directory] = await Promise.all([companyTimeZone(), companyDirectory()]);
	const emails = new Map(directory.people.map((person) => [person.personID, person.email]));
	const names = new Map(directory.people.map((person) => [person.personID, person.name]));
	const timeZones = new Map(
		directory.people.map((person) => [person.personID, timeZoneOfPerson(person, companyZone)])
	);
	return {
		requesterID: directory.requesterID,
		emailOf: (memberID) => emails.get(memberID) ?? '',
		nameOf: (memberID) => names.get(memberID) || emails.get(memberID) || '',
		timeZoneOf: (memberID) => timeZones.get(memberID) || companyZone
	};
}

const leaveErrorOfRefusal = new Map<string, EmployeeLeaveErrorCode>([
	['invalid_input', 'invalidInput'],
	['leave_not_found', 'requestNotFound'],
	['access_denied', 'invalidStatus'],
	['record_refused', 'invalidStatus']
]);

export async function askTheRecord<Answer>(
	name: string,
	input: Record<string, unknown>
): Promise<Answer> {
	try {
		return await invokeTool<Answer>(name, input);
	} catch (refusal) {
		if (refusal instanceof ToolRefused) {
			throw new EmployeeLeaveAPIError(leaveErrorOfRefusal.get(refusal.errorCode ?? '') ?? null, refusal.status);
		}
		throw refusal;
	}
}
