import { addLocalDays, localDateKey, startOfLocalWeek } from '$lib/local-day';

export const calendarFirstWeekday = 0;

export type CalendarGridWeek = {
	startDateKey: string;
	days: Date[];
};

export function calendarGridDateFromKey(dateKey: string): Date {
	const [year = '1970', month = '1', day = '1'] = dateKey.split('-');
	return new Date(Number(year), Number(month) - 1, Number(day), 0, 0, 0, 0);
}

export function startOfCalendarGridMonth(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0);
}

export function calendarGridMonthAnchorWeekStart(date: Date, firstWeekday: number): Date {
	return startOfLocalWeek(startOfCalendarGridMonth(date), firstWeekday);
}

export function isSameCalendarGridDay(first: Date, second: Date): boolean {
	return localDateKey(first) === localDateKey(second);
}

export function calendarGridWeek(weekStart: Date): CalendarGridWeek {
	return {
		startDateKey: localDateKey(weekStart),
		days: Array.from({ length: 7 }, (_, dayOffset) => addLocalDays(weekStart, dayOffset))
	};
}

export function calendarGridWeeks(anchorDate: Date, weeksBefore: number, weeksAfter: number, firstWeekday: number): CalendarGridWeek[] {
	const anchorWeekStart = startOfLocalWeek(anchorDate, firstWeekday);
	const weekCount = weeksBefore + weeksAfter + 1;
	return Array.from({ length: weekCount }, (_, weekIndex) =>
		calendarGridWeek(addLocalDays(anchorWeekStart, (weekIndex - weeksBefore) * 7))
	);
}

export function calendarGridMinutesFromMidnight(date: Date): number {
	return date.getHours() * 60 + date.getMinutes();
}

export function calendarGridDateAtMinutes(day: Date, minutes: number): Date {
	return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes, 0, 0);
}
