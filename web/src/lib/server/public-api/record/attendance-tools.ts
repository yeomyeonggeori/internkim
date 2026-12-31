import { z } from 'zod';
import type { attendanceAddInputSchema, attendanceChangesPageGetInputSchema, attendanceDeleteInputSchema, attendanceListInputSchema, attendanceUpdateInputSchema } from '../catalog/tools';
import { attendanceChangeReasonText } from '$lib/attendance/change-reason';
import { dayIn, dayOfInstant, dayShifted, instantOfDay } from './days';
import { personName } from '$lib/person-name';
import { listPageSize } from '../catalog/list-page';
import { attendancePage } from './attendance-page';
import { cursorOfPosition, positionOfCursor } from './list-page';
import { personOfHint } from './people';
import { ownerNamedBy, whoseRecords, whoseRecordsHolds } from './whose';
import {
	attendanceBackdatedAfterMinutes,
	attendanceByID,
	attendanceClock,
	attendanceOfCompany,
	timeOfInstant,
	NoSuchAttendanceRecord,
	type AttendanceRow
} from './attendance';
import { personTimeZoneOf, requesterTimeZoneOf, type RecordContext } from './company';
import type { AttendanceAnnouncer } from './attendance-announcement';
import { attendanceAddResultSchema, attendanceListResultSchema } from '../catalog/tools';
import { InputRefused, refusalOfPostgresError } from '../refusal';

const defaultWindowDays = 30;
const hintWindowDays = 90;
const mostRecentRows = 20000;
const changesPerPage = 24;

export type AnsweredAttendance = {
	eventID: string;
	personID: string;
	person: string;
	kind: string;
	date: string;
	time: string;
	occurredAt: string;
	location: string | null;
	wasCorrected: boolean;
	originalDate: string | null;
	originalTime: string | null;
	originalOccurredAt: string | null;
	reason: string | null;
};

function answeredAttendance(context: RecordContext, row: AttendanceRow): AnsweredAttendance {
	const nameOf = new Map(context.people.map((person) => [person.personID, personName(person.name, context.locale)]));
	const zone = personTimeZoneOf(context, row.member_id);
	return {
		eventID: row.id,
		personID: row.member_id,
		person: nameOf.get(row.member_id) ?? row.member_id,
		kind: row.kind,
		date: dayOfInstant(zone, row.occurred_at),
		time: timeOfInstant(zone, row.occurred_at),
		occurredAt: new Date(row.occurred_at).toISOString(),
		location: row.location,
		wasCorrected: row.original_occurred_at !== null,
		originalDate: row.original_occurred_at
			? dayOfInstant(zone, row.original_occurred_at)
			: null,
		originalTime: row.original_occurred_at
			? timeOfInstant(zone, row.original_occurred_at)
			: null,
		originalOccurredAt: row.original_occurred_at
			? new Date(row.original_occurred_at).toISOString()
			: null,
		reason: row.edit_reason
	};
}

function describedAttendance(context: RecordContext, row: AttendanceRow): string {
	const answered = answeredAttendance(context, row);
	return `${answered.person} · ${answered.kind} · ${answered.date} ${answered.time}`;
}

function windowOf(context: RecordContext, from: string | undefined, to: string | undefined) {
	const zone = requesterTimeZoneOf(context);
	const today = dayIn(zone, context.now);
	const firstDay = from?.trim() || dayShifted(today, -defaultWindowDays);
	const lastDay = to?.trim() || today;
	return {
		firstDay,
		lastDay,
		from: instantOfDay(zone, firstDay),
		to: instantOfDay(zone, lastDay, true)
	};
}

function targetMember(context: RecordContext, personHint: string | undefined): string {
	return personHint ? personOfHint(context.people, personHint).personID : context.requesterID;
}

async function rowsInWindow(
	context: RecordContext,
	personHints: string[] | undefined,
	scope: string | undefined,
	from: string | undefined,
	to: string | undefined
): Promise<{ rows: AttendanceRow[]; memberID: string | null; firstDay: string; lastDay: string }> {
	const window = windowOf(context, from, to);
	const whose = whoseRecords(context.people, personHints, scope, context.requesterID);
	const rows = await attendanceOfCompany(context.caller, window.from, window.to, mostRecentRows, whose.everyone ? undefined : whose.personIDs);
	return {
		rows: rows.filter((row) => whoseRecordsHolds(whose, row.member_id)),
		memberID: ownerNamedBy(whose) || null,
		firstDay: window.firstDay,
		lastDay: window.lastDay
	};
}

// An identifier is asked for by name, because scanning a window for it would
// miss any record the window or the row ceiling left out.
async function attendanceOfHint(context: RecordContext, hint: string): Promise<AttendanceRow> {
	const asked = hint.trim();
	if (!asked) throw new NoSuchAttendanceRecord(hint, []);

	const named = await attendanceByID(context.caller, asked).catch(() => null);
	if (named) return named;

	const found = await rowsInWindow(context, undefined, 'all', reachableFrom(context), undefined);
	const described = found.rows.filter((row) => describedAttendance(context, row).includes(asked));
	if (described.length === 1) return described[0];
	throw new NoSuchAttendanceRecord(
		hint,
		described.map((row) => describedAttendance(context, row))
	);
}

export type AttendanceListInput = z.infer<typeof attendanceListInputSchema>;

export type AttendanceChangesPageGetInput = z.infer<typeof attendanceChangesPageGetInputSchema>;

const attendanceChangesPageSchema = attendanceListResultSchema.pick({ attendance: true }).extend({
	totalCount: z.number(),
	pageOffset: z.number(),
	pageLimit: z.number()
});

export async function attendanceChangesPageGet(context: RecordContext, input: AttendanceChangesPageGetInput) {
	const window = windowOf(context, input.from, input.to);
	const whose = whoseRecords(context.people, input.personHints, input.scope, context.requesterID);
	const offset = input.cursor === undefined ? input.pageOffset ?? 0 : offsetOfCursor(input.cursor);
	const [changes, serverTime, backdatedAfterMinutes] = await Promise.all([
		context.caller.rpc('attendance_changes_page', {
			from_timestamp: window.from,
			to_timestamp: window.to,
			page_offset: offset,
			page_limit: input.limit ?? input.pageLimit ?? listPageSize,
			team_search: input.teamSearch ?? '',
			actor_search: input.changedBySearch ?? '',
			selected_members: whose.everyone ? null : whose.personIDs,
			selected_team_key: input.selectedTeamKey || null,
			selected_actor: input.selectedChangedByID || null
		}),
		attendanceClock(context.caller),
		attendanceBackdatedAfterMinutes(context.caller)
	]);
	if (changes.error) throw refusalOfPostgresError(changes.error);
	const page = attendanceChangesPageSchema.parse(changes.data);
	const nextOffset = offset + page.attendance.length;
	return {
		scope: 'everyone',
		personID: null,
		personName: '',
		from: window.firstDay,
		to: window.lastDay,
		serverTime,
		backdatedAfterMinutes,
		count: page.attendance.length,
		...page,
		...(nextOffset < page.totalCount ? { nextCursor: cursorOfPosition([String(nextOffset)]) } : {})
	};
}

function offsetOfCursor(cursor: string): number {
	const [offset] = positionOfCursor('attendance_changes_page_get', cursor, ([written]) => /^\d+$/.test(written));
	return Number(offset);
}

export async function attendanceList(context: RecordContext, input: AttendanceListInput) {
	if (input.handWrittenOnly && input.pageOffset !== undefined) {
		return attendanceChangesPageGet(context, { ...input, cursor: undefined, limit: input.pageLimit ?? changesPerPage });
	}

	const window = windowOf(context, input.from, input.to);
	const whose = whoseRecords(context.people, input.personHints, input.scope, context.requesterID);
	const memberID = ownerNamedBy(whose) || null;
	const [page, serverTime, backdatedAfterMinutes] = await Promise.all([
		attendancePage(context.caller, { whose, from: window.from, to: window.to, handWrittenOnly: input.handWrittenOnly === true }, input),
		attendanceClock(context.caller),
		attendanceBackdatedAfterMinutes(context.caller)
	]);
	return {
		scope: memberID ? 'person' : 'everyone',
		personID: memberID,
		personName: memberID
			? personName(context.people.find((one) => one.personID === memberID)?.name ?? '', context.locale)
			: '',
		from: window.firstDay,
		to: window.lastDay,
		serverTime,
		backdatedAfterMinutes,
		count: page.items.length,
		attendance: page.items.map((row) => answeredAttendance(context, row)),
		totalCount: page.totalCount,
		...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
	};
}

export type AttendanceAddInput = z.infer<typeof attendanceAddInputSchema>;

export async function attendanceAdd(
	context: RecordContext,
	input: AttendanceAddInput,
	announceAttendance?: AttendanceAnnouncer
) {
	const target = targetMember(context, input.personHint);
	const { data, error } = await context.caller.rpc('attendance_add', {
		target_member: target,
		kind: input.kind,
		local_date: input.date?.trim() || null,
		local_time: input.time?.trim() || null,
		location: input.location?.trim() || null,
		reason: input.reasonCode ? attendanceChangeReasonText(input.reasonCode) : input.reason?.trim() || null
	});
	if (error) throw refusalOfPostgresError(error);
	const added = attendanceAddResultSchema.parse(data);
	if (clocksTheRequesterNow(input)) {
		await announceAttendance?.({ what: 'clock', colleagues: added.status === 'added' });
	} else if (added.status !== 'asked') {
		await announceClockSilently(context.requesterID, target, announceAttendance);
	}
	return added;
}

function clocksTheRequesterNow(input: AttendanceAddInput): boolean {
	return !input.personHint && !input.date && !input.time;
}

export type AttendanceUpdateInput = z.infer<typeof attendanceUpdateInputSchema>;

export async function attendanceUpdate(
	context: RecordContext,
	input: AttendanceUpdateInput,
	announceAttendance?: AttendanceAnnouncer
) {
	if (input.undoOnly) {
		if (input.corrections?.length !== 1) throw new InputRefused('Undo needs one exact event ID');
		return undoAttendanceChange(context, input.corrections[0].eventHint ?? '', announceAttendance);
	}
	const corrections = [];
	const affectedMembers = new Set<string>();
	for (const correction of input.corrections ?? []) {
		const row = await attendanceOfHint(context, correction.eventHint ?? '');
		affectedMembers.add(row.member_id);
		const held = answeredAttendance(context, row);
		corrections.push({
			event_id: row.id,
			local_date: correction.date?.trim() || held.date,
			local_time: correction.time?.trim() || held.time,
			location: correction.location?.trim() || held.location
		});
	}

	const { data, error } = await context.caller.rpc('attendance_correct', {
		corrections,
		reason: input.reasonCode ? attendanceChangeReasonText(input.reasonCode) : input.reason?.trim() || null
	});
	if (error) throw refusalOfPostgresError(error);
	const answered = { ...answeredWrite(data), eventID: corrections[0].event_id };
	if (answered.status !== 'asked') {
		for (const memberID of affectedMembers) {
			await announceClockSilently(context.requesterID, memberID, announceAttendance);
		}
	}
	return answered;
}

export type AttendanceDeleteInput = z.infer<typeof attendanceDeleteInputSchema>;

export async function attendanceDelete(
	context: RecordContext,
	input: AttendanceDeleteInput,
	announceAttendance?: AttendanceAnnouncer
) {
	if (input.undoOnly) return undoAttendanceChange(context, input.eventHint ?? '', announceAttendance);
	const row = await attendanceOfHint(context, input.eventHint ?? '');

	const { data, error } = await context.caller.rpc('attendance_remove', {
		event_id: row.id,
		reason: input.reasonCode ? attendanceChangeReasonText(input.reasonCode) : input.reason?.trim() || null
	});
	if (error) throw refusalOfPostgresError(error);
	const answered = answeredWrite(data);
	if (answered.status !== 'asked') {
		await announceClockSilently(context.requesterID, row.member_id, announceAttendance);
	}
	return answered;
}

async function undoAttendanceChange(
	context: RecordContext,
	eventID: string,
	announceAttendance?: AttendanceAnnouncer
) {
	const existing = await attendanceByID(context.caller, eventID).catch(() => null);
	const { data, error } = await context.caller.rpc('attendance_change_undo', { event_id: eventID });
	if (error) throw refusalOfPostgresError(error);
	const answered = answeredWrite(data);
	if (answered.status !== 'asked') {
		await announceClockSilently(context.requesterID, existing?.member_id ?? context.requesterID, announceAttendance);
	}
	return answered;
}

async function announceClockSilently(
	requesterID: string,
	targetMemberID: string,
	announceAttendance?: AttendanceAnnouncer
): Promise<void> {
	if (!announceAttendance) return;
	await announceAttendance({
		what: 'clock',
		colleagues: false,
		refreshOnly: true,
		...(targetMemberID !== requesterID ? { targetMemberID } : {})
	});
}

function reachableFrom(context: RecordContext): string {
	return dayShifted(dayIn(requesterTimeZoneOf(context), context.now), -hintWindowDays);
}

function answeredWrite(written: unknown) {
	const answer = (written ?? {}) as { status?: string; eventID?: string; backdated?: boolean };
	return {
		status: answer.status ?? 'unknown',
		eventID: answer.eventID ?? null,
		backdated: answer.backdated === true
	};
}
