import { createCalendarModelEvent as createEvent, type CalendarModelEvent as DayTaskEvent } from './calendar-event-model';
import type { CalendarEvent, CalendarEventPayload } from './calendar-event-persistence';
import type { CalendarHoliday } from './calendar-holiday-persistence';
import { calendarParticipantInputs, calendarParticipantsFromUnknown } from './calendar-participants';
import { eventReminderLeadOf } from '$lib/calendar/event-reminder-lead';
import { normalizedEventSpan } from '$lib/calendar/whole-day-span';
import { dayIn, deviceTimeZone, shiftDay, wallDateTimeIn } from '$lib/time';

export type CalendarDateParts = {
	year: number;
	month: number;
	day: number;
};

export function dayTaskEventFromCalendarEvent(event: CalendarEvent): DayTaskEvent {
	const timeZone = event.timeZone.trim() || undefined;
	const span = normalizedEventSpan(event.startISO, event.endISO, event.timeZone, event.isAllDay);
	return createEvent({
		id: event.id,
		title: event.title,
		description: event.description,
		start: span.isAllDay ? localDateFromISODate(event.startISO, timeZone) : new Date(event.startISO),
		end: span.isAllDay ? dayBeforeLocalISODate(span.endISO, timeZone) : new Date(span.endISO),
		allDay: span.isAllDay,
		calendarId: 'internkim',
		meta: {
			uid: event.uid,
			location: event.location,
			color: event.color,
			participants: calendarParticipantsFromUnknown(event.participants),
			isOpenToCompany: event.isOpenToCompany ?? false,
			reminderMinutesBefore: eventReminderLeadOf(event.reminderMinutesBefore),
			timeZone: event.timeZone,
			createdByEmail: event.createdByEmail,
			createdByName: event.createdByName,
			createdByImage: event.createdByImage ?? '',
			updatedByEmail: event.updatedByEmail ?? '',
			updatedByName: event.updatedByName ?? '',
			updatedByImage: event.updatedByImage ?? '',
			updatedByAt: event.updatedByAt ?? '',
			updatedAt: event.updatedAt,
			readOnly: event.readOnly ?? false,
			source: event.source ?? ''
		}
	});
}

export function dayTaskEventFromCalendarHoliday(holiday: CalendarHoliday): DayTaskEvent {
	const date = localDateFromCalendarDateParts(calendarDatePartsFromISODate(holiday.date));
	return createEvent({
		id: holiday.id,
		title: holiday.title,
		description: '',
		start: date,
		end: date,
		allDay: true,
		calendarId: 'holidays',
		meta: {
			color: holiday.color,
			countryCode: holiday.countryCode ?? '',
			readOnly: true,
			source: holiday.source
		}
	});
}

export function calendarEventPayloadFromDayTaskEvent(
	event: DayTaskEvent,
	color: string
): CalendarEventPayload {
	const participants = calendarParticipantInputs(calendarParticipantsFromUnknown(event.meta?.participants));
	return {
		eventID: event.id,
		title: event.title || 'Untitled event',
		description: event.description ?? '',
		location: typeof event.meta?.location === 'string' ? event.meta.location : '',
		startsAt: calendarEdgeWritten(event.start, event.allDay ?? false),
		endsAt: calendarEdgeWritten(event.end, event.allDay ?? false),
		isAllDay: event.allDay ?? false,
		color,
		reminderMinutesBefore: eventReminderLeadOf(event.meta?.reminderMinutesBefore),
		participants,
		isOpenToCompany: participants.length === 0 && event.meta?.isOpenToCompany !== false
	};
}

export function eventStartDate(event: DayTaskEvent): Date {
	return event.allDay ? localDateFromCalendarDateParts(calendarDatePartsFromDate(event.start)) : new Date(event.start);
}

export function eventEndDate(event: DayTaskEvent): Date {
	return event.allDay ? localDateFromCalendarDateParts(calendarDatePartsFromDate(event.end)) : new Date(event.end);
}

function calendarEdgeWritten(edge: Date, isWholeDay: boolean): string {
	if (!isWholeDay) return edge.toISOString();
	return dayWritten(calendarDatePartsFromDate(edge));
}

function dayWritten(dateParts: CalendarDateParts): string {
	const month = String(dateParts.month).padStart(2, '0');
	const day = String(dateParts.day).padStart(2, '0');
	return `${dateParts.year}-${month}-${day}`;
}

function calendarDatePartsFromDate(value: Date): CalendarDateParts {
	return {
		year: value.getFullYear(),
		month: value.getMonth() + 1,
		day: value.getDate()
	};
}

function localDateFromCalendarDateParts(dateParts: CalendarDateParts): Date {
	return new Date(dateParts.year, dateParts.month - 1, dateParts.day);
}

function calendarDatePartsInTimeZone(instant: string, timeZone: string | undefined): CalendarDateParts {
	const zone = timeZone || deviceTimeZone() || 'UTC';
	const moment = wallDateTimeIn(instant, zone);
	return { year: moment.year, month: moment.month, day: moment.day };
}

function localDateFromISODate(isoDate: string, timeZone: string | undefined): Date {
	return localDateFromCalendarDateParts(calendarDatePartsInTimeZone(isoDate, timeZone));
}

function calendarDatePartsFromISODate(isoDate: string): CalendarDateParts {
	const matches = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
	if (!matches) throw new Error(`Invalid calendar date: ${isoDate}`);
	return {
		year: Number(matches[1]),
		month: Number(matches[2]),
		day: Number(matches[3])
	};
}

function dayBeforeLocalISODate(isoDate: string, timeZone: string | undefined): Date {
	const zone = timeZone || deviceTimeZone() || 'UTC';
	return localDateFromCalendarDateParts(calendarDatePartsFromISODate(shiftDay(dayIn(zone, isoDate), -1)));
}
