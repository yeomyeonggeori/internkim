import { ViewType } from '../calendar-view-type';
import { calendarViewType } from './calendar-embed-view-helpers';
import { loadSavedCalendarView } from './calendar-storage';

export function requestedCalendarDate(searchParams: URLSearchParams): Date | null {
	const dateValue = searchParams.get('date') ?? '';
	if (!dateValue) return null;
	const parsedDate = new Date(`${dateValue}T00:00:00`);
	return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
}

export function initialCalendarDate(searchParams: URLSearchParams, today = new Date()): Date {
	return requestedCalendarDate(searchParams) ?? today;
}

export function initialCalendarEventID(searchParams: URLSearchParams): string {
	return searchParams.get('event') ?? '';
}

export function initialCalendarView(isBrowser: boolean): ViewType {
	return calendarViewType(loadSavedCalendarView(isBrowser));
}
