import type {
	EmployeeLeavePreviewRequest,
	EmployeeLeaveRequest
} from '../../routes/attendance/leave/employee-leave-types';
import type {
	LeaveManagementAdjustment,
	LeaveManagementDaysCorrection,
	LeaveManagementEmployee,
	LeaveManagementPart,
	LeaveManagementPastLeave,
	LeaveManagementPayload,
	LeaveManagementPerson,
	LeaveManagementTimeCorrection
} from '../../routes/attendance/management/leave-management-types';
import { EmployeeLeaveAPIError } from '../../routes/attendance/leave/employee-leave-api-error';
import {
	companyDateOfTimestamp,
	companyDateTimeISO,
	leaveDisplayRange,
	partDayConsumed
} from './supabase-leave-range';
import { annualLeaveTypeID } from './leave-policy-defaults';
import { leaveDaysInYear, leaveYearOf } from './leave-year-share';
import { leaveCountsAsUsage } from './supabase-leave-summary';
import {
	askTheRecord,
	employeeLeaveRequestOfRow,
	leaveInFull,
	leaveSpanAsked,
	type LeaveRow
} from './supabase-leave';
import {
	companyDirectory,
	companySettings,
	everyLeaveBalance,
	leaveBalanceOfPerson,
	type RecordLeave
} from './attendance-record';
import { supabaseLeaveTypeDirectory, type LeaveTypeDirectory } from './supabase-leave-types';

type CompanyRow = { timezone: string };
type DirectoryMember = {
	id: string;
	email: string | null;
	name: string | null;
	timezone: string | null;
};

type LeaveUsageSource = {
	company: CompanyRow;
	members: DirectoryMember[];
	leaves: LeaveRow[];
	targetYear: number;
	leaveTypes: LeaveTypeDirectory;
};

type LeaveUsage = Pick<LeaveManagementEmployee, 'usedMilliDays' | 'reservedMilliDays'>;

function timeZoneOf(member: DirectoryMember, source: LeaveUsageSource): string {
	return member.timezone || source.company.timezone;
}

export async function supabaseLeaveManagement(
	employeeEmail = '',
	showPart: (part: LeaveManagementPart) => void = () => undefined
): Promise<LeaveManagementPayload> {
	const membersRequest = leaveManagementMembers().then((members) => {
		showPart({ employees: members.map(personOf) });
		return members;
	});
	const leaveTypesRequest = supabaseLeaveTypeDirectory().then((leaveTypes) => {
		showPart({ balanceTrackingMode: leaveTypes.trackingMode });
		return leaveTypes;
	});
	const usageRequest = readLeaveUsageSource(membersRequest, leaveTypesRequest).then((source) => {
		showPart({
			employees: source.members.map((member) => ({ ...personOf(member), ...usageOf(member, source) })),
			requests: requestsOf(employeeEmail, source)
		});
		return source;
	});
	const [source, answeredBalances] = await Promise.all([usageRequest, everyLeaveBalance()]);
	const grantedTo = new Map(answeredBalances.balances.map((balance) => [balance.personID, balance.grantedDays]));
	const employees = source.members.map((member) => employeeOf(member, source, grantedTo.get(member.id) ?? null));
	const payload: LeaveManagementPayload = {
		balanceTrackingMode: source.leaveTypes.trackingMode,
		leaveTypes: source.leaveTypes.offered,
		employees
	};
	const employee = employees.find((candidate) => candidate.email === employeeEmail);
	const requests = requestsOf(employeeEmail, source);
	return employee && requests ? { ...payload, detail: { employee, requests } } : payload;
}

function requestsOf(employeeEmail: string, source: LeaveUsageSource): EmployeeLeaveRequest[] | undefined {
	const selected = source.members.find((member) => member.email === employeeEmail);
	if (!employeeEmail || !selected) return undefined;
	return source.leaves
		.filter((leave) => leave.member_id === selected.id)
		.sort((left, right) => right.starts_at.localeCompare(left.starts_at))
		.map((leave) =>
			employeeLeaveRequestOfRow(leave, timeZoneOf(selected, source), source.leaveTypes.nameOf)
		);
}

export async function adjustSupabaseManagedLeave(input: LeaveManagementAdjustment): Promise<void> {
	const company = await readCompany();
	const answered = await leaveBalanceOfPerson(input.employeeEmail);
	const granted = answered.balances[0]?.grantedDays ?? null;
	if (granted === null) throw new EmployeeLeaveAPIError('invalidStatus', 409);
	const next = granted + input.amountMilliDays / 1000;
	if (next < 0) throw new EmployeeLeaveAPIError('insufficientBalance', 409);

	await askTheRecord('leave_grant_set', { personHint: input.employeeEmail, days: next });
}

export async function createSupabaseManagedPastLeave(input: LeaveManagementPastLeave): Promise<void> {
	const company = await readCompany();
	const member = await readMemberByEmail(input.employeeEmail);
	const request: EmployeeLeavePreviewRequest = {
		leaveTypeID: input.leaveTypeID,
		unit: input.unit,
		startDate: input.startDate,
		endDate: input.endDate || input.startDate,
		partialPeriod: input.partialPeriod || undefined,
		startTime: input.startTime || undefined
	};
	const span = leaveSpanAsked(request, member.timezone || company.timezone);

	const filed = await askTheRecord<RecordLeave>('leave_request', {
		personHint: input.employeeEmail,
		kind: input.leaveTypeID,
		startsAt: span.startsAt,
		endsAt: span.endsAt,
		...partDayConsumed(request),
		note: input.reason
	});
	await askTheRecord('leave_decide', { leaveHint: filed.leaveID, decision: 'approved' });
}

export async function cancelSupabaseManagedLeaveRequest(requestID: string): Promise<void> {
	await askTheRecord('leave_delete', { leaveHint: requestID });
}

export async function correctSupabaseManagedLeaveDays(
	requestID: string,
	input: LeaveManagementDaysCorrection
): Promise<void> {
	await askTheRecord('leave_update', {
		leaveHint: requestID,
		startsAt: input.startDate,
		endsAt: input.endDate,
		reason: input.reason.trim()
	});
}

export async function correctSupabaseManagedLeaveTime(
	requestID: string,
	input: LeaveManagementTimeCorrection
): Promise<void> {
	const company = await readCompany();
	const member = await readMemberByEmail(input.employeeEmail);
	const timeZone = member.timezone || company.timezone;
	const existing = (await leaveInFull()).find((leave) => leave.id === requestID);
	if (!existing) throw new EmployeeLeaveAPIError('requestNotFound', 404);
	const localDate = companyDateOfTimestamp(existing.starts_at, timeZone);

	await askTheRecord('leave_update', {
		leaveHint: requestID,
		startsAt: companyDateTimeISO(localDate, input.startTime, timeZone),
		endsAt: companyDateTimeISO(localDate, input.endTime, timeZone)
	});
}

async function readLeaveUsageSource(
	membersRequest: Promise<DirectoryMember[]>,
	leaveTypesRequest: Promise<LeaveTypeDirectory>
): Promise<LeaveUsageSource> {
	const [company, members, leaves, leaveTypes] = await Promise.all([
		readCompany(),
		membersRequest,
		leaveInFull(),
		leaveTypesRequest
	]);
	const targetYear = leaveYearOf(
		companyDateOfTimestamp(new Date().toISOString(), company.timezone),
		leaveTypes.yearStart.month,
		leaveTypes.yearStart.day
	);
	return {
		company,
		members,
		leaves,
		targetYear,
		leaveTypes
	};
}

async function readCompany(): Promise<CompanyRow> {
	const settings = await companySettings();
	return { timezone: settings.timeZone };
}

async function leaveManagementMembers(): Promise<DirectoryMember[]> {
	const directory = await companyDirectory();
	return directory.people
		.map((person) => ({
			id: person.personID,
			email: person.email || null,
			name: person.name || null,
			timezone: person.timeZone || null
		}))
		.sort((left, right) => (left.email ?? '').localeCompare(right.email ?? ''));
}

async function readMemberByEmail(email: string): Promise<DirectoryMember> {
	const member = (await leaveManagementMembers()).find((row) => row.email === email);
	if (!member) throw new EmployeeLeaveAPIError('requestNotFound', 404);
	return member;
}

function personOf(member: DirectoryMember): LeaveManagementPerson {
	return { email: member.email ?? '', displayName: member.name ?? member.email ?? '' };
}

function usageOf(member: DirectoryMember, source: LeaveUsageSource): LeaveUsage {
	let usedMilliDays = 0;
	let reservedMilliDays = 0;
	for (const leave of source.leaves) {
		if (leave.member_id !== member.id) continue;
		if (!leaveCountsAsUsage(source.leaveTypes.trackingMode, leave.is_deducted)) continue;
		const days = daysFallingInTargetYear(leave, source, timeZoneOf(member, source));
		if (days === 0) continue;
		const milliDays = Math.round(days * 1000);
		if (leave.status === 'approved') usedMilliDays += milliDays;
		if (leave.status === 'requested') reservedMilliDays += milliDays;
	}
	return { usedMilliDays, reservedMilliDays };
}

function employeeOf(
	member: DirectoryMember,
	source: LeaveUsageSource,
	grantedDays: number | null
): LeaveManagementEmployee {
	const isUnlimited = source.leaveTypes.trackingMode === 'unlimited';
	const grantedMilliDays = isUnlimited || grantedDays === null ? 0 : Math.round(grantedDays * 1000);
	const { usedMilliDays, reservedMilliDays } = usageOf(member, source);
	const availableMilliDays = isUnlimited ? 0 : grantedMilliDays - usedMilliDays;
	return {
		...personOf(member),
		grantedMilliDays,
		availableMilliDays,
		reservedMilliDays,
		usedMilliDays,
		expiringMilliDays: 0,
		balances: [
			{
				leaveTypeID: annualLeaveTypeID,
				leaveTypeName: source.leaveTypes.nameOf(annualLeaveTypeID),
				grantedMilliDays,
				availableMilliDays,
				reservedMilliDays,
				usedMilliDays,
				expiredMilliDays: 0,
				nextExpiryMilliDays: 0
			}
		]
	};
}

function daysFallingInTargetYear(
	leave: LeaveRow,
	source: LeaveUsageSource,
	timeZone: string
): number {
	const range = leaveDisplayRange(leave.starts_at, leave.ends_at, leave.days, timeZone);
	return leaveDaysInYear(
		leave.days,
		range.startDate,
		range.endDate || range.startDate,
		source.targetYear,
		source.leaveTypes.yearStart.month,
		source.leaveTypes.yearStart.day
	);
}
