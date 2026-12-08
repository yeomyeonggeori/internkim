import type { z } from 'zod';
import type { calendarListInputSchema } from '../catalog/tools';
import { sizeOfHours, sizeOfWholeDays } from '$lib/task/task-sizes';
import { normalizedEventSpan } from '$lib/calendar/whole-day-span';
import { personName } from '$lib/person-name';
import {
	calendarMembersOfPeople,
	companyCalendarEntries,
	type CompanyCalendarEntry,
	type CompanyCalendarReader,
	type CompanyCalendarSource
} from './company-calendar';
import { crmColumnsWritten, writeCRMColumns } from './crm-tools';
import type { Weekday } from '$lib/time';
import {
	assertWeekdayMatches,
	dayIn,
	dayOfInstant,
	endWritten,
	inclusiveEndDay,
	instantOfDay,
	instantWritten,
	isTheSameMoment,
	momentIn,
	startWritten,
	weekWindow
} from './days';
import { labelOf } from './labels';
import { peopleOfHints } from './people';
import { whoseRecords, whoseRecordsHoldsAny, type WhoseRecords } from './whose';
import { requesterTimeZoneOf, type RecordContext } from './company';
import { ascendingPositions, pageOf } from './list-page';
import { deleteTask, saveTask, savedTaskByID, taskFromHint, type TaskRow } from './tasks';
import { Refusal, InputRefused, RecordAlreadyHolds } from '../refusal';

type EventWritten = {
	title?: string;
	startsAt?: string;
	endsAt?: string;
	startWeekday?: Weekday;
	endWeekday?: Weekday;
	note?: string;
	location?: string;
	isWholeDay?: boolean;
	everyoneAttends?: boolean;
	notifyMinutesBefore?: number;
	participantPersonHints?: string[];
	business?: string;
	type?: string;
	organizationHint?: string;
	opportunityHint?: string;
	contactHint?: string;
};

export type AnsweredAttendee = {
	personID: string;
	name: string;
	email?: string;
};

export type AnsweredEvent = {
	eventID: string;
	title: string;
	note: string;
	location: string;
	startsAt: string;
	endsAt: string;
	isWholeDay: boolean;
	isOpenToCompany?: true;
	notifyMinutesBefore?: number;
	participants: AnsweredAttendee[];
	updatedAt: string;
};

export type AnsweredCalendarEntry = AnsweredEvent & {
	source: CompanyCalendarSource;
	readOnly: boolean;
};

const millisecondsPerHour = 60 * 60 * 1000;

export class CalendarEventVersionConflict extends Refusal {
	readonly status = 409;
	readonly errorCode = 'calendar_event_version_conflict';
	readonly failureStage = 'resolution';
	readonly retryable = true;
	readonly safeRetry = false;

	constructor(readonly updatedAt: string) {
		super('this event changed since the version named here was read');
	}

	get details() {
		return { updatedAt: this.updatedAt };
	}
}

function versionOfEvent(row: TaskRow): string {
	const version = row.updated_at.trim();
	if (Number.isNaN(Date.parse(version))) {
		throw new Error(`the record answered event ${row.id} with an updatedAt that is not a moment`);
	}
	return version;
}

function refuseAVersionThatMovedOn(current: string, expectedUpdatedAt: string | undefined): void {
	if (expectedUpdatedAt === undefined) return;
	const named = Date.parse(expectedUpdatedAt);
	if (Number.isNaN(named)) throw new InputRefused('expectedUpdatedAt is not a moment');
	if (named === Date.parse(current)) return;
	throw new CalendarEventVersionConflict(current);
}

export function sizeOfEvent(startsAt: string, endsAt: string, isWholeDay: boolean): string {
	const hours = (new Date(endsAt).getTime() - new Date(startsAt).getTime()) / millisecondsPerHour;
	if (!isWholeDay) return sizeOfHours(hours);
	return sizeOfWholeDays(Math.max(1, Math.round(hours / 24)));
}

export function locationNameOf(location: unknown): string {
	if (typeof location === 'string') return location;
	if (typeof location === 'object' && location !== null) {
		const named = (location as { name?: unknown }).name;
		if (typeof named === 'string') return named;
	}
	return '';
}

function attendeesOfRow(context: RecordContext, row: TaskRow): AnsweredAttendee[] {
	const personOf = new Map(context.people.map((person) => [person.personID, person]));
	return row.task_participant.map(({ member_id }) => {
		const person = personOf.get(member_id);
		if (!person) return { personID: member_id, name: '' };
		const name = personName(person.name, context.locale);
		return { personID: member_id, name, ...(person.email ? { email: person.email } : {}) };
	});
}

function answeredEvent(context: RecordContext, row: TaskRow): AnsweredEvent {
	const initialZone = row.is_whole_day ? context.timeZone : requesterTimeZoneOf(context);
	const span =
		row.starts_at && row.ends_at
			? normalizedEventSpan(row.starts_at, row.ends_at, initialZone, row.is_whole_day)
			: { isAllDay: row.is_whole_day, endISO: row.ends_at ?? '' };
	const zone = span.isAllDay ? context.timeZone : initialZone;
	return {
		eventID: row.id,
		title: row.title,
		note: row.note ?? '',
		location: locationNameOf(row.location),
		startsAt: row.starts_at ? momentIn(zone, row.starts_at) : '',
		endsAt: span.endISO ? momentIn(zone, span.endISO) : '',
		isWholeDay: span.isAllDay,
		...(row.is_open_to_company ? { isOpenToCompany: true as const } : {}),
		...(row.notify_minutes_before ? { notifyMinutesBefore: row.notify_minutes_before } : {}),
		participants: attendeesOfRow(context, row),
		updatedAt: row.updated_at
	};
}

type EventScope = { attendees: string[]; isOpenToCompany: boolean };

function scopeOfEvent(context: RecordContext, written: EventWritten, row: TaskRow | null): EventScope {
	if (written.everyoneAttends) return { attendees: [], isOpenToCompany: true };
	if (written.participantPersonHints !== undefined) {
		const attendees = peopleOfHints(context.people, written.participantPersonHints, 'participant').map(
			(person) => person.personID
		);
		const isOpenToCompany = written.everyoneAttends === undefined && attendees.length === 0;
		return { attendees, isOpenToCompany };
	}
	if (row && !(written.everyoneAttends === false && row.is_open_to_company)) {
		return {
			attendees: row.task_participant.map(({ member_id }) => member_id),
			isOpenToCompany: row.is_open_to_company
		};
	}
	return { attendees: [context.requesterID], isOpenToCompany: false };
}

function isRequestedOfSomebodyElse(requesterID: string, attendees: string[]): boolean {
	if (attendees.length === 0) return false;
	return !attendees.includes(requesterID);
}

function eventWriteArguments(
	context: RecordContext,
	written: EventWritten,
	row: TaskRow | null
): Record<string, unknown> {
	const business = labelOf(context.labels.businesses, written.business, row ? row.business : null);
	const type = labelOf(context.labels.types, written.type, row ? row.type : null);
	const rawIsWholeDay = written.isWholeDay ?? row?.is_whole_day ?? false;
	const timezone = rawIsWholeDay ? context.timeZone : requesterTimeZoneOf(context);
	const startsAt =
		written.startsAt !== undefined ? startWritten(timezone, written.startsAt, rawIsWholeDay) : row?.starts_at ?? '';
	const rawEndsAt =
		written.endsAt !== undefined
			? endWritten(timezone, written.endsAt, rawIsWholeDay)
			: row?.ends_at ?? '';
	if (!startsAt || !rawEndsAt) throw new InputRefused('an event runs from a moment to a moment');
	if (rawEndsAt <= startsAt) throw new InputRefused('an event ends after it starts');
	const span = normalizedEventSpan(startsAt, rawEndsAt, timezone, rawIsWholeDay);
	const isWholeDay = span.isAllDay;
	const endsAt = span.endISO;
	assertWeekdayMatches('startsAt', dayOfInstant(timezone, startsAt), written.startWeekday);
	assertWeekdayMatches(
		'endsAt',
		isWholeDay ? inclusiveEndDay(timezone, endsAt) : dayOfInstant(timezone, endsAt),
		written.endWeekday
	);

	const location = written.location !== undefined ? written.location.trim() : locationNameOf(row?.location);
	const notify =
		written.notifyMinutesBefore !== undefined
			? written.notifyMinutesBefore
			: row?.notify_minutes_before ?? null;
	const { attendees, isOpenToCompany } = scopeOfEvent(context, written, row);
	return {
		target_task_id: row?.id ?? null,
		...(row
			? {}
			: {
					target_status: isRequestedOfSomebodyElse(context.requesterID, attendees)
						? 'requested'
						: 'planned'
				}),
		target_size: row?.organization_id ? row.size : sizeOfEvent(startsAt, endsAt, isWholeDay),
		target_title: written.title ?? row?.title ?? '',
		target_note: written.note !== undefined ? written.note || null : row?.note ?? null,
		target_business: business,
		target_type: type,
		target_location: location ? { name: location } : null,
		target_starts_at: startsAt,
		target_ends_at: endsAt,
		target_is_whole_day: isWholeDay,
		target_is_event: true,
		target_notify_minutes_before: notify !== null && notify > 0 ? notify : null,
		target_participant_ids: attendees,
		target_is_open_to_company: isOpenToCompany,
		...(row ? { target_expected_updated_at: row.updated_at } : {})
	};
}

export async function eventOfHint(context: RecordContext, hint: string): Promise<TaskRow> {
	return taskFromHint(context.caller, hint, true, context.requesterID);
}

async function eventByID(context: RecordContext, eventID: string): Promise<TaskRow> {
	return savedTaskByID(context.caller, eventID, true);
}

export class CalendarEventDuplicate extends Refusal {
	readonly status = 409;
	readonly errorCode = 'calendar_event_duplicate';
	readonly failureStage = 'resolution';
	readonly retryable = false;
	readonly safeRetry = false;

	constructor(readonly eventID: string) {
		super('this company already holds this event at this time with these people');
	}

	get details() {
		return this.eventID ? { eventID: this.eventID } : {};
	}
}

// The record's duplicate trigger names the clashing event by title and not by
// id, so which event it was has to be looked up rather than read off the error.
async function savedOrRefusedAsADuplicate(
	context: RecordContext,
	writeArguments: Record<string, unknown>
): Promise<string> {
	try {
		return await saveTask(context.caller, writeArguments);
	} catch (refusal) {
		if (!(refusal instanceof RecordAlreadyHolds)) throw refusal;
		throw new CalendarEventDuplicate(await eventAlreadyHeld(context, writeArguments));
	}
}

async function eventAlreadyHeld(
	context: RecordContext,
	writeArguments: Record<string, unknown>
): Promise<string> {
	const { data } = await context.caller
		.from('task')
		.select('id, starts_at, ends_at, is_open_to_company, task_participant (member_id)')
		.eq('is_event', true)
		.eq('title', writeArguments.target_title)
		.neq('id', writeArguments.target_task_id ?? '00000000-0000-0000-0000-000000000000')
		.returns<Pick<TaskRow, 'id' | 'starts_at' | 'ends_at' | 'is_open_to_company' | 'task_participant'>[]>();

	const attendees = new Set(writeArguments.target_participant_ids as string[]);
	const clashing = (data ?? []).find(
		(row) =>
			isTheSameHeldMoment(row.starts_at, writeArguments.target_starts_at) &&
			isTheSameHeldMoment(row.ends_at, writeArguments.target_ends_at) &&
			row.is_open_to_company === writeArguments.target_is_open_to_company &&
			row.task_participant.length === attendees.size &&
			row.task_participant.every(({ member_id }) => attendees.has(member_id))
	);
	return clashing?.id ?? '';
}

function isTheSameHeldMoment(held: string | null, written: unknown): boolean {
	if (!held || typeof written !== 'string') return false;
	return isTheSameMoment(held, written);
}

export async function eventAdd(context: RecordContext, input: EventWritten): Promise<AnsweredEvent> {
	if (!input.title?.trim()) throw new InputRefused('an event needs a title');
	const saved = await savedOrRefusedAsADuplicate(context, eventWriteArguments(context, input, null));
	await writeCRMColumns(context, saved, await crmColumnsWritten(context, input, null));
	return answeredEvent(context, await eventByID(context, saved));
}

export async function eventUpdate(
	context: RecordContext,
	input: EventWritten & { eventHint?: string; expectedUpdatedAt?: string }
): Promise<AnsweredEvent> {
	if (!input.eventHint) throw new InputRefused('an update names the event it changes');
	const row = await eventOfHint(context, input.eventHint);
	refuseAVersionThatMovedOn(versionOfEvent(row), input.expectedUpdatedAt);
	const saved = await savedOrRefusedAsADuplicate(context, eventWriteArguments(context, input, row));
	await writeCRMColumns(context, saved, await crmColumnsWritten(context, input, row));
	return answeredEvent(context, await eventByID(context, saved));
}

export async function eventDelete(
	context: RecordContext,
	input: { eventHint?: string; expectedUpdatedAt?: string }
): Promise<{ eventID: string; deleted: true }> {
	if (!input.eventHint) throw new InputRefused('a deletion names the event it removes');
	const row = await eventOfHint(context, input.eventHint);
	refuseAVersionThatMovedOn(versionOfEvent(row), input.expectedUpdatedAt);
	await deleteTask(context.caller, row.id);
	return { eventID: row.id, deleted: true };
}

export type EventListInput = z.infer<typeof calendarListInputSchema>;

const entriesByStart = {
	positionOf: (entry: CompanyCalendarEntry) => [entry.startISO, entry.source, entry.id],
	compare: ascendingPositions
};

export function eventWindowOf(context: RecordContext, input: EventListInput): { from: string; to: string } {
	const zone = requesterTimeZoneOf(context);
	if (input.weekFrom !== undefined || input.weekTo !== undefined) {
		const window = weekWindow(
			zone,
			context.now,
			input.weekFrom ?? 0,
			input.weekTo ?? input.weekFrom ?? 0
		);
		return {
			from: instantWritten(zone, window.from),
			to: instantWritten(zone, window.to, true)
		};
	}
	if (!input.startsAt && !input.endsAt) return upcomingWindow(context);
	if (input.startsAt) {
		const from = instantWritten(zone, input.startsAt);
		const to = input.endsAt
			? instantWritten(zone, input.endsAt, true)
			: shiftedByDays(from, 1);
		return { from, to };
	}
	const to = instantWritten(zone, input.endsAt as string, true);
	return { from: shiftedByDays(to, -1), to };
}

function upcomingWindow(context: RecordContext): { from: string; to: string } {
	const zone = requesterTimeZoneOf(context);
	const today = dayIn(zone, context.now);
	const from = instantOfDay(zone, today);
	return { from, to: shiftedByDays(from, 7) };
}

function shiftedByDays(instant: string, days: number): string {
	return new Date(Date.parse(instant) + days * 24 * 60 * 60 * 1000).toISOString();
}

function calendarReaderOf(context: RecordContext): CompanyCalendarReader {
	return {
		caller: context.caller,
		members: calendarMembersOfPeople(context.people),
		timeZone: context.timeZone,
		locale: context.locale,
		leaveTypeNames: context.leaveTypeNames
	};
}

function answeredEntry(context: RecordContext, entry: CompanyCalendarEntry): AnsweredCalendarEntry {
	const zone = entry.isAllDay
		? entry.timeZone || context.timeZone
		: requesterTimeZoneOf(context);
	return {
		eventID: entry.id,
		title: entry.title,
		note: entry.description,
		location: entry.location,
		startsAt: momentIn(zone, entry.startISO),
		endsAt: momentIn(zone, entry.endISO),
		isWholeDay: entry.isAllDay,
		...(entry.isOpenToCompany ? { isOpenToCompany: true as const } : {}),
		...(entry.reminderMinutesBefore ? { notifyMinutesBefore: entry.reminderMinutesBefore } : {}),
		participants: entry.participants,
		updatedAt: entry.updatedAt,
		source: entry.source,
		readOnly: entry.readOnly
	};
}

export function isOnScheduleOf(whose: WhoseRecords, entry: CompanyCalendarEntry): boolean {
	if (entry.isOpenToCompany) return true;
	return whoseRecordsHoldsAny(whose, entry.participants.map((participant) => participant.personID));
}

export async function eventList(context: RecordContext, input: EventListInput) {
	const whose = whoseRecords(context.people, input.personHints, input.scope, context.requesterID);
	const window = eventWindowOf(context, input);
	const entries = await companyCalendarEntries(
		calendarReaderOf(context),
		new Date(window.from),
		new Date(window.to)
	);

	const asked = (input.query ?? '').trim().toLowerCase();
	const found = entries.filter((entry) => {
		if (!isOnScheduleOf(whose, entry)) return false;
		if (!asked) return true;
		const searched = `${entry.title} ${entry.description} ${entry.location}`;
		return searched.toLowerCase().includes(asked);
	});
	const { items, totalCount, nextCursor } = pageOf('event_list', found, entriesByStart, input);
	return {
		events: items.map((entry) => answeredEntry(context, entry)),
		totalCount,
		...(nextCursor ? { nextCursor } : {})
	};
}
