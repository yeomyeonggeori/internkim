import type { CalendarEvent } from '../../calendar/embed/calendar-event-persistence';
import { fetchCalendarEvents } from '../../calendar/embed/calendar-event-persistence';
import { addDays } from '../shared/attendance-date';

export function loadCalendarEventsBetween(firstDate: string, lastDate: string): Promise<CalendarEvent[]> {
	return fetchCalendarEvents(dateFromKey(firstDate), dateFromKey(addDays(lastDate, 1)));
}

function dateFromKey(date: string): Date {
	return new Date(`${date}T00:00:00`);
}
