import { isPlainDay } from '$lib/time';

export type RecurringHoliday = { date: string; recursAnnually?: boolean };

export function holidayDatesBetween(holiday: RecurringHoliday, startDate: string, endDate: string): string[] {
	return occurrencesOf(holiday, startDate, endDate).filter((date) => date >= startDate && date < endDate);
}

export function companyHolidayDatesInMonth(holidays: RecurringHoliday[], month: string): string[] {
	const dates = holidays.flatMap((holiday) => holidayDatesBetween(holiday, `${month}-01`, monthAfter(month)));
	return [...new Set(dates)].sort();
}

export function monthAfter(month: string): string {
	const [year, monthNumber] = month.split('-').map(Number);
	return monthNumber === 12
		? `${year + 1}-01-01`
		: `${year}-${String(monthNumber + 1).padStart(2, '0')}-01`;
}

function occurrencesOf({ date, recursAnnually }: RecurringHoliday, startDate: string, endDate: string): string[] {
	if (!isPlainDay(date)) return [];
	if (!recursAnnually) return [date];
	const firstYear = Number(startDate.slice(0, 4));
	const lastYear = Number(endDate.slice(0, 4));
	return Array.from({ length: lastYear - firstYear + 1 }, (_, index) => `${firstYear + index}${date.slice(4)}`).filter(isPlainDay);
}
