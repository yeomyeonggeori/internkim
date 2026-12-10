import { addLocalDays, localDateKey, startOfLocalDay, startOfLocalWeek } from '$lib/local-day';
import { ViewType, type ViewType as CalendarViewType } from '../calendar-view-type';
import { calendarFirstWeekday } from '../grid/calendar-grid-dates';

export const mobileTwoDayWeekDayCount = 2;
export const desktopWeekDayCount = 7;

export function calendarWeekNavigationDayCount(isMobileTwoDayWeekView: boolean): number {
	return isMobileTwoDayWeekView ? mobileTwoDayWeekDayCount : desktopWeekDayCount;
}

export function isCalendarMobileTwoDayWeekView(view: CalendarViewType, isMobile: boolean): boolean {
	return view === ViewType.WEEK && isMobile;
}

export function calendarTimelineDisplayDayCount(
	view: CalendarViewType,
	isMobileTwoDayWeekView: boolean
): number {
	if (view === ViewType.WEEK) return calendarWeekNavigationDayCount(isMobileTwoDayWeekView);
	return 1;
}

export function calendarTimelineDisplayStartDate(
	currentDate: Date,
	view: CalendarViewType,
	isMobileTwoDayWeekView: boolean
): Date {
	if (view === ViewType.WEEK && !isMobileTwoDayWeekView) return startOfLocalWeek(currentDate, calendarFirstWeekday);
	return startOfLocalDay(currentDate);
}

export function calendarMobileTwoDayWeekDateKeyForColumn(currentDate: Date, columnIndex: number): string {
	return localDateKey(addLocalDays(startOfLocalWeek(currentDate, calendarFirstWeekday), columnIndex));
}
