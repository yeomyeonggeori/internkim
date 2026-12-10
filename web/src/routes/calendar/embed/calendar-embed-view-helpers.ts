import { ViewType } from '../calendar-view-type';
import type { CalendarViewValue } from '../calendar-navigation-message';

export function normalizedVisibleDate(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
}

export function calendarViewMessageValue(viewType: ViewType): CalendarViewValue {
	if (viewType === ViewType.DAY) return 'day';
	if (viewType === ViewType.WEEK) return 'week';
	return 'month';
}

export function calendarViewType(view: CalendarViewValue): ViewType {
	if (view === 'day') return ViewType.DAY;
	if (view === 'week') return ViewType.WEEK;
	return ViewType.MONTH;
}
