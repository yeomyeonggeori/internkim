import type { CalendarModelEvent as DayTaskEvent } from '../embed/calendar-event-model';
import { isLocalWholeDaySpan } from '$lib/calendar/whole-day-span';
import { eventEndDate, eventStartDate } from '../embed/calendar-event-mapping';
import { calendarParticipantsFromUnknown } from '../embed/calendar-participants';
import type { CalendarGridEvent } from './calendar-grid-layout';
import { addLocalDays, localDateKey, startOfLocalDay } from '$lib/local-day';

export const defaultCalendarEventColor = '#3b82f6';

export function calendarGridEventFromDayTaskEvent(event: DayTaskEvent): CalendarGridEvent {
	const start = eventStartDate(event);
	const end = eventEndDate(event);
	const explicitAllDay = event.allDay ?? false;
	const inferred = explicitAllDay ? { isAllDay: true, exclusiveEnd: addLocalDays(startOfLocalDay(end), 1) } : isLocalWholeDaySpan(start, end);
	const isAllDay = inferred.isAllDay;
	const isHoliday = event.calendarId === 'holidays';
	return {
		id: event.id,
		title: event.title || '',
		start: isAllDay ? startOfLocalDay(start) : start,
		end: isAllDay ? inferred.exclusiveEnd : end,
		isAllDay,
		color: typeof event.meta?.color === 'string' && event.meta.color ? event.meta.color : defaultCalendarEventColor,
		participants: calendarParticipantsFromUnknown(event.meta?.participants),
		readOnly: isHoliday || event.meta?.readOnly === true,
		isHoliday
	};
}

export function calendarGridEventsFromDayTaskEvents(events: DayTaskEvent[]): CalendarGridEvent[] {
	return events.map(calendarGridEventFromDayTaskEvent);
}

export function calendarGridHolidayDateKeys(events: CalendarGridEvent[]): Set<string> {
	const dateKeys = new Set<string>();
	for (const event of events) {
		if (!event.isHoliday) continue;
		for (let day = startOfLocalDay(event.start); day < event.end; day = addLocalDays(day, 1)) {
			dateKeys.add(localDateKey(day));
		}
	}
	return dateKeys;
}
