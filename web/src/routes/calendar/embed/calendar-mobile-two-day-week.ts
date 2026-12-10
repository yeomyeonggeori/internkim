import { ViewType, type ViewType as CalendarViewType } from '../calendar-view-type';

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
	if (view === ViewType.WEEK && !isMobileTwoDayWeekView) return startOfWeek(currentDate);
	return startOfDay(currentDate);
}

export function calendarMobileTwoDayWeekDateKeyForColumn(currentDate: Date, columnIndex: number): string {
	const date = addDays(startOfWeek(currentDate), columnIndex);
	return dateKey(date);
}

function startOfWeek(date: Date): Date {
	const weekStartDate = startOfDay(date);
	weekStartDate.setDate(weekStartDate.getDate() - weekStartDate.getDay());
	return weekStartDate;
}

function startOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
	const nextDate = startOfDay(date);
	nextDate.setDate(nextDate.getDate() + days);
	return nextDate;
}

function dateKey(date: Date): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
