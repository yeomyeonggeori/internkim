import { companyTimeZone } from '$lib/company/company-settings';
import { everyPageOf } from '$lib/record/every-page';
import { dayOffColor } from './day-off-color';
import { eventReminderLeadOf } from './event-reminder-lead';
import { normalizedEventSpan } from './whole-day-span';
import type { CalendarEvent } from '../../routes/calendar/embed/calendar-event-persistence';
import type { CalendarParticipant } from '../../routes/calendar/embed/calendar-participants';

export type AnsweredParticipant = { personID?: string; name: string; email?: string };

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
	participants: AnsweredParticipant[];
	updatedAt: string;
};

type AnsweredEntry = AnsweredEvent & {
	source: 'event' | 'leave';
	readOnly: boolean;
};

export async function companyCalendarEntries(from: Date, to: Date, requestedTimeZone = companyTimeZone()): Promise<CalendarEvent[]> {
	const [pages, timeZone] = await Promise.all([
		everyPageOf<{ events: AnsweredEntry[]; nextCursor?: string }>('event_list', {
			scope: 'all',
			startsAt: from.toISOString(),
			endsAt: to.toISOString()
		}),
		requestedTimeZone
	]);
	return pages.flatMap((page) => page.events).map((entry) => calendarEventOfEntry(entry, timeZone));
}

function calendarEventOfEntry(entry: AnsweredEntry, timeZone: string): CalendarEvent {
	const isDayOff = entry.source === 'leave';
	const person = entry.participants[0];
	const span = normalizedEventSpan(entry.startsAt, entry.endsAt, timeZone, entry.isWholeDay);
	return {
		id: entry.eventID,
		uid: entry.eventID,
		title: entry.title,
		description: entry.note,
		location: entry.location,
		startISO: entry.startsAt,
		endISO: span.endISO,
		timeZone,
		isAllDay: span.isAllDay,
		color: isDayOff ? dayOffColor : '',
		participants: entry.participants.map(calendarParticipant),
		isOpenToCompany: entry.isOpenToCompany === true,
		createdByEmail: isDayOff ? person?.email ?? '' : '',
		createdByName: isDayOff ? person?.name ?? '' : '',
		reminderMinutesBefore: eventReminderLeadOf(entry.notifyMinutesBefore),
		updatedAt: entry.updatedAt,
		readOnly: entry.readOnly,
		source: entry.source
	};
}

function calendarParticipant(participant: AnsweredParticipant): CalendarParticipant {
	return {
		personID: participant.personID ?? '',
		name: participant.name,
		email: participant.email
	};
}
