import type { z } from 'zod';
import type { leaveBalanceInputSchema, leaveDecideInputSchema, leaveDeleteInputSchema, leaveGrantSetInputSchema, leaveListInputSchema, leaveRequestInputSchema, leaveReturnEarlyInputSchema, leaveUpdateInputSchema } from '../catalog/tools';
import { leaveYearOf } from '$lib/attendance/leave-year-share';
import {
	assertWeekdayMatches,
	dayIn,
	dayOfInstant,
	endWritten,
	inclusiveEndDay,
	instantWritten,
	momentIn,
	startWritten
} from './days';
import { personName } from '$lib/person-name';
import { personOfHint } from './people';
import { ownerNamedBy, whoseRecords, whoseRecordsHolds } from './whose';
import { descendingPositions, pageOf } from './list-page';
import {
	leaveBalancesOfCompany,
	leaveDaysGranted,
	leaveDaysRemaining,
	leaveKindOf,
	leaveOfCompany,
	NoSuchLeave,
	type LeaveBalanceRow,
	type LeaveRow
} from './leave';
import { personTimeZoneOf, requesterTimeZoneOf, type RecordContext } from './company';
import type { AttendanceAnnouncer } from './attendance-announcement';
import type { WorkspaceDecision } from '../catalog/tools';
import { InputRefused, refusalOfPostgresError } from '../refusal';
import { leaveUsageIn } from './leave-usage';
import { wholeDaysConsumed } from './leave-working-days';

export type AnsweredLeave = {
	leaveID: string;
	personID: string;
	person: string;
	kindID: string;
	kind: string;
	days: number;
	status: string;
	isPaid: boolean;
	isDeducted: boolean;
	startDate: string;
	endDate: string;
	startsAt: string;
	endsAt: string;
	note: string | null;
	originalLeaveID: string | null;
	replacedLeave?: { leaveID: string; startDate: string; endDate: string };
};

const halfADay = 0.5;

function lastDayCovered(timezone: string, row: LeaveRow): string {
	return Number(row.days) > halfADay
		? inclusiveEndDay(timezone, row.ends_at)
		: dayOfInstant(timezone, row.ends_at);
}

function answeredLeave(context: RecordContext, row: LeaveRow): AnsweredLeave {
	const nameOf = new Map(context.people.map((person) => [person.personID, personName(person.name, context.locale)]));
	const zone = personTimeZoneOf(context, row.member_id);
	const startDate = dayOfInstant(zone, row.starts_at);
	const endDate = lastDayCovered(zone, row);
	return {
		leaveID: row.id,
		personID: row.member_id,
		person: nameOf.get(row.member_id) ?? row.member_id,
		kindID: row.kind,
		kind: context.leaveTypeNames.get(row.kind) ?? row.kind,
		days: Number(row.days),
		status: row.status,
		isPaid: row.is_paid,
		isDeducted: row.is_deducted,
		startDate,
		endDate,
		startsAt: momentIn(zone, row.starts_at),
		endsAt: momentIn(zone, row.ends_at),
		note: row.note,
		originalLeaveID: row.original_leave_id
	};
}

function describedLeave(context: RecordContext, row: LeaveRow): string {
	const answered = answeredLeave(context, row);
	return `${answered.person} · ${answered.kind} · ${answered.startDate}`;
}

function leaveOfHint(context: RecordContext, rows: LeaveRow[], hint: string): LeaveRow {
	const asked = hint.trim();
	if (!asked) throw new NoSuchLeave(hint, []);

	const byID = rows.find((row) => row.id === asked);
	if (byID) return byID;

	const described = rows.filter((row) => describedLeave(context, row).includes(asked));
	if (described.length === 1) return described[0];
	throw new NoSuchLeave(hint, described.map((row) => describedLeave(context, row)));
}

async function leaveByID(context: RecordContext, leaveID: string): Promise<LeaveRow> {
	const written = (await leaveOfCompany(context.caller)).find((row) => row.id === leaveID);
	if (!written) throw new NoSuchLeave(leaveID, []);
	return written;
}

function personNameOf(context: RecordContext, personID: string): string {
	if (!personID) return '';
	return personName(context.people.find((person) => person.personID === personID)?.name ?? '', context.locale);
}

function targetMember(context: RecordContext, personHint: string | undefined): string {
	return personHint ? personOfHint(context.people, personHint).personID : context.requesterID;
}

export type LeaveListInput = z.infer<typeof leaveListInputSchema>;

const leaveNewestFirst = {
	positionOf: (row: LeaveRow) => [row.starts_at, row.id],
	compare: descendingPositions
};

export async function leaveList(context: RecordContext, input: LeaveListInput) {
	const whose = whoseRecords(context.people, input.personHints, input.scope, context.requesterID);
	const requesterZone = requesterTimeZoneOf(context);
	const from = input.from ? dayIn(requesterZone, instantWritten(requesterZone, input.from)) : '';
	const to = input.to ? dayIn(requesterZone, instantWritten(requesterZone, input.to, true)) : '';

	const rows = (await leaveOfCompany(context.caller)).filter((row) => {
		if (!whoseRecordsHolds(whose, row.member_id)) return false;
		if (input.status && row.status !== input.status) return false;
		const rowZone = personTimeZoneOf(context, row.member_id);
		const startDate = dayOfInstant(rowZone, row.starts_at);
		const endDate = lastDayCovered(rowZone, row);
		if (from && endDate < from) return false;
		if (to && startDate > to) return false;
		return true;
	});

	const { items, totalCount, nextCursor } = pageOf('leave_list', rows, leaveNewestFirst, input);
	return {
		scope: whose.everyone ? 'everyone' : 'person',
		personID: ownerNamedBy(whose) || null,
		personName: personNameOf(context, ownerNamedBy(whose)),
		statusFilter: input.status ?? null,
		count: items.length,
		totalCount,
		leave: items.map((row) => answeredLeave(context, row)),
		registeredKinds: context.leaveKinds.map((kind) => kind.name),
		...(nextCursor ? { nextCursor } : {})
	};
}

export type AnsweredBalance = {
	personID: string;
	personName: string;
	grantedDays: number | null;
	remainingDays: number | null;
	usedDays: number | null;
	reservedDays: number | null;
	tracking: string;
};

function answeredBalance(
	context: RecordContext,
	{ memberID, grantedDays, remainingDays }: LeaveBalanceRow,
	leaves: LeaveRow[],
	year: number
): AnsweredBalance {
	const hasEntitlement = grantedDays !== null;
	const usage = mayReadLeaveOf(context, memberID)
		? leaveUsageIn(leavesOf(context, leaves, memberID), year, context.leaveYearStart, hasEntitlement)
		: null;
	return {
		personID: memberID,
		personName: personNameOf(context, memberID),
		grantedDays,
		remainingDays,
		usedDays:
			grantedDays === null || remainingDays === null
				? usage?.usedDays ?? null
				: Number((grantedDays - remainingDays).toFixed(2)),
		reservedDays: usage?.reservedDays ?? null,
		tracking: hasEntitlement ? 'managed' : 'unlimited'
	};
}

function mayReadLeaveOf(context: RecordContext, memberID: string): boolean {
	if (memberID === context.requesterID) return true;
	return context.people.some((person) => person.personID === context.requesterID && person.isAdmin);
}

function leavesOf(context: RecordContext, leaves: LeaveRow[], memberID: string): AnsweredLeave[] {
	return leaves.filter((row) => row.member_id === memberID).map((row) => answeredLeave(context, row));
}

async function balanceOfOne(
	context: RecordContext,
	memberID: string,
	year: number
): Promise<AnsweredBalance> {
	const [[balance], leaves] = await Promise.all([
		balancesOfPeople(context, [memberID], year),
		leaveOfCompany(context.caller)
	]);
	return answeredBalance(context, balance, leaves, year);
}

function balancesOfPeople(context: RecordContext, memberIDs: string[], year: number): Promise<LeaveBalanceRow[]> {
	return Promise.all(
		memberIDs.map(async (memberID) => {
			const [grantedDays, remainingDays] = await Promise.all([
				leaveDaysGranted(context.caller, memberID),
				leaveDaysRemaining(context.caller, memberID, year)
			]);
			return { memberID, grantedDays, remainingDays };
		})
	);
}

export type LeaveBalanceInput = z.infer<typeof leaveBalanceInputSchema>;

export async function leaveBalance(context: RecordContext, input: LeaveBalanceInput) {
	const accrued = await context.caller.rpc('leave_accrue_due');
	if (accrued.error) throw refusalOfPostgresError(accrued.error);
	const whose = whoseRecords(context.people, input.personHints, input.scope, context.requesterID);
	const balanceZone =
		!whose.everyone && whose.personIDs.length === 1
			? personTimeZoneOf(context, whose.personIDs[0])
			: requesterTimeZoneOf(context);
	const year =
		input.year ??
		leaveYearOf(
			dayIn(balanceZone, context.now),
			context.leaveYearStart.month,
			context.leaveYearStart.day
		);
	const [rows, leaves] = await Promise.all([
		whose.everyone
			? leaveBalancesOfCompany(context.caller, year)
			: balancesOfPeople(context, whose.personIDs, year),
		leaveOfCompany(context.caller)
	]);
	const balances = rows.map((row) => answeredBalance(context, row, leaves, year));

	return {
		scope: whose.everyone ? 'everyone' : 'person',
		year,
		count: balances.length,
		balances
	};
}

export type LeaveGrantSetInput = z.infer<typeof leaveGrantSetInputSchema>;

export async function leaveGrantSet(
	context: RecordContext,
	input: LeaveGrantSetInput
): Promise<AnsweredBalance> {
	const memberID = personOfHint(context.people, input.personHint ?? '').personID;
	const { error } = await context.caller.rpc('member_leave_days_set', {
		target_member: memberID,
		granted_days: input.days
	});
	if (error) throw refusalOfPostgresError(error);

	const year = leaveYearOf(
		dayIn(personTimeZoneOf(context, memberID), context.now),
		context.leaveYearStart.month,
		context.leaveYearStart.day
	);
	return balanceOfOne(context, memberID, year);
}

export type LeaveReturnEarlyInput = z.infer<typeof leaveReturnEarlyInputSchema>;

type ReturnedEarly = {
	shortened?: boolean;
	leaveID?: string | null;
	endsAt?: string | null;
	days?: number | string | null;
};

export async function leaveReturnEarly(
	context: RecordContext,
	input: LeaveReturnEarlyInput,
	announceAttendance?: AttendanceAnnouncer
) {
	const { data, error } = await context.caller.rpc('leave_return_early', {
		work_location: input.location?.trim() || ''
	});
	if (error) throw refusalOfPostgresError(error);
	await announceAttendance?.({ what: 'clock', colleagues: true });

	const answered = (data ?? {}) as ReturnedEarly;
	return {
		shortened: answered.shortened === true,
		leaveID: answered.leaveID ?? null,
		endsAt: answered.endsAt ? new Date(answered.endsAt).toISOString() : null,
		days: answered.days === null || answered.days === undefined ? null : Number(answered.days)
	};
}

export type LeaveRequestInput = z.infer<typeof leaveRequestInputSchema>;

export async function leaveRequest(
	context: RecordContext,
	input: LeaveRequestInput,
	announceAttendance?: AttendanceAnnouncer
): Promise<AnsweredLeave> {
	if (!input.startsAt || !input.endsAt) throw new InputRefused('a leave request names the days it covers');
	if (input.days !== undefined && input.days <= 0) {
		throw new InputRefused('a part of a day consumes more than nothing; a half day is 0.5');
	}

	const memberID = targetMember(context, input.personHint);
	const zone = personTimeZoneOf(context, memberID);
	const isWholeDay = input.days === undefined || input.days > halfADay;
	const startsAt = startWritten(zone, input.startsAt, isWholeDay);
	const endsAt = endWritten(zone, input.endsAt, isWholeDay);
	if (Date.parse(endsAt) <= Date.parse(startsAt)) {
		throw new InputRefused('a leave must end after it starts');
	}
	assertWeekdayMatches('startsAt', dayOfInstant(zone, startsAt), input.startWeekday);
	assertWeekdayMatches(
		'endsAt',
		isWholeDay ? inclusiveEndDay(zone, endsAt) : dayOfInstant(zone, endsAt),
		input.endWeekday
	);

	const kind = leaveKindOf(context.leaveKinds, input.kind ?? '');
	const days = isWholeDay
		? await wholeDaysConsumed(context, dayOfInstant(zone, startsAt), inclusiveEndDay(zone, endsAt))
		: input.days ?? 0;
	const original = input.originalLeaveHint?.trim()
		? answeredLeave(context, leaveOfHint(context, await leaveOfCompany(context.caller), input.originalLeaveHint))
		: null;
	const written = {
		member_id: memberID,
		kind: kind.id,
		is_paid: kind.isPaid,
		is_deducted: kind.isDeducted,
		days: -days,
		status: 'requested',
		starts_at: startsAt,
		ends_at: endsAt,
		note: input.note?.trim() || null,
		original_leave_id: original?.leaveID ?? null
	};

	const { data, error } = await context.caller.from('leave').insert(written).select('id').single<{ id: string }>();
	if (error) throw refusalOfPostgresError(error);
	const filed = answeredLeave(context, await leaveByID(context, data.id));
	if (original) {
		return {
			...filed,
			replacedLeave: { leaveID: original.leaveID, startDate: original.startDate, endDate: original.endDate }
		};
	}
	if (written.member_id === context.requesterID) await announceAttendance?.({ what: 'leave' });
	return filed;
}

export type LeaveUpdateInput = z.infer<typeof leaveUpdateInputSchema>;

export async function leaveUpdate(
	context: RecordContext,
	input: LeaveUpdateInput
): Promise<AnsweredLeave> {
	if (input.days !== undefined && input.days <= 0) {
		throw new InputRefused('a leave consumes more than nothing; a half day is 0.5');
	}

	const row = leaveOfHint(context, await leaveOfCompany(context.caller), input.leaveHint ?? '');
	const held = answeredLeave(context, row);
	const zone = personTimeZoneOf(context, row.member_id);
	const isWholeDay = (input.days ?? held.days) > halfADay;
	const startsAt = startWritten(zone, input.startsAt ?? held.startDate, isWholeDay);
	const endsAt = endWritten(zone, input.endsAt ?? held.endDate, isWholeDay);
	if (Date.parse(endsAt) <= Date.parse(startsAt)) {
		throw new InputRefused('a leave must end after it starts');
	}
	assertWeekdayMatches('startsAt', dayOfInstant(zone, startsAt), input.startWeekday);
	assertWeekdayMatches(
		'endsAt',
		isWholeDay ? inclusiveEndDay(zone, endsAt) : dayOfInstant(zone, endsAt),
		input.endWeekday
	);
	const isSpanAsked = input.startsAt !== undefined || input.endsAt !== undefined || input.days !== undefined;
	const days = isWholeDay && isSpanAsked
		? await wholeDaysConsumed(context, dayOfInstant(zone, startsAt), inclusiveEndDay(zone, endsAt))
		: input.days ?? held.days;
	const corrected: Record<string, unknown> = {
		days: -days,
		starts_at: startsAt,
		ends_at: endsAt
	};
	if (input.kind?.trim()) {
		const kind = leaveKindOf(context.leaveKinds, input.kind);
		corrected.kind = kind.id;
		corrected.is_paid = kind.isPaid;
		corrected.is_deducted = kind.isDeducted;
	}
	if (input.note !== undefined) corrected.note = input.note.trim() || null;

	const { error } = await context.caller
		.from('leave')
		.update(corrected)
		.eq('id', row.id)
		.select('id')
		.single<{ id: string }>();
	if (error) throw refusalOfPostgresError(error);
	const answered = answeredLeave(context, await leaveByID(context, row.id));
	if (answered.startDate === held.startDate && answered.endDate === held.endDate) return answered;
	return {
		...answered,
		replacedLeave: { leaveID: held.leaveID, startDate: held.startDate, endDate: held.endDate }
	};
}

export type LeaveDeleteInput = z.infer<typeof leaveDeleteInputSchema>;

export async function leaveDelete(
	context: RecordContext,
	input: LeaveDeleteInput
): Promise<AnsweredLeave> {
	const row = leaveOfHint(context, await leaveOfCompany(context.caller), input.leaveHint ?? '');
	const taken = answeredLeave(context, row);
	const { error } = await context.caller
		.from('leave')
		.delete()
		.eq('id', row.id)
		.select('id')
		.single<{ id: string }>();
	if (error) throw refusalOfPostgresError(error);
	return taken;
}

export type LeaveDecideInput = z.infer<typeof leaveDecideInputSchema>;

export async function leaveDecide(
	context: RecordContext,
	input: LeaveDecideInput
): Promise<AnsweredLeave> {
	const rows = await leaveOfCompany(context.caller);
	const row = leaveOfHint(context, rows, input.leaveHint ?? '');
	const { error } = await context.caller
		.from('leave')
		.update({ status: input.decision })
		.eq('id', row.id)
		.select('id')
		.single<{ id: string }>();
	if (error) throw refusalOfPostgresError(error);
	return answeredLeave(context, await leaveByID(context, row.id));
}
