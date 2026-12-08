import type { CalendarModelEvent as DayTaskEvent } from '../embed/calendar-event-model';
import { isLocalWholeDaySpan } from '$lib/calendar/whole-day-span';
import { eventEndDate, eventStartDate } from '../embed/calendar-event-mapping';
import { calendarParticipantsFromUnknown } from '../embed/calendar-participants';
import { addCalendarGridDays, startOfCalendarGridDay } from './calendar-grid-dates';
import type { CalendarGridEvent } from './calendar-grid-layout';

export const defaultCalendarEventColor = '#3b82f6';

export function calendarGridEventFromDayTaskEvent(event: DayTaskEvent): CalendarGridEvent {
	const start = eventStartDate(event);
	const end = eventEndDate(event);
	const explicitAllDay = event.allDay ?? false;
	const inferred = explicitAllDay ? { isAllDay: true, exclusiveEnd: addCalendarGridDays(startOfCalendarGridDay(end), 1) } : isLocalWholeDaySpan(start, end);
	const isAllDay = inferred.isAllDay;
	return {
		id: event.id,
		title: event.title || '',
		start: isAllDay ? startOfCalendarGridDay(start) : start,
		end: isAllDay ? inferred.exclusiveEnd : end,
		isAllDay,
		color: typeof event.meta?.color === 'string' && event.meta.color ? event.meta.color : defaultCalendarEventColor,
		participants: calendarParticipantsFromUnknown(event.meta?.participants),
		readOnly: event.calendarId === 'holidays' || event.meta?.readOnly === true,
		displayPriority: event.calendarId === 'holidays' ? 0 : 1
	};
}

export function calendarGridEventsFromDayTaskEvents(events: DayTaskEvent[]): CalendarGridEvent[] {
	return events.map(calendarGridEventFromDayTaskEvent);
}
