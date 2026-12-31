import { companyDateOf } from '$lib/company-time';
import { companyTimeZone } from '$lib/company/company-settings';
import { readDaysOff } from '$lib/company/days-off';
import { shiftDay } from '$lib/time';
import { calendarHolidayOf, type CalendarHoliday, type CalendarHolidayLocale } from './holiday';

export type SupabaseCalendarHolidays = {
	holidays: CalendarHoliday[];
	degraded: boolean;
};

export async function supabaseCalendarHolidays(
	startDate: Date,
	endDate: Date,
	locale: CalendarHolidayLocale,
	requestedTimeZone = companyTimeZone()
): Promise<SupabaseCalendarHolidays> {
	const timeZone = await requestedTimeZone;
	const { country, daysOff, missesNationalHolidays } = await readDaysOff({
		firstDay: companyDateOf(startDate, timeZone),
		lastDay: shiftDay(companyDateOf(endDate, timeZone), -1)
	});
	return {
		holidays: daysOff.map((day) => calendarHolidayOf(day, country, locale)),
		degraded: missesNationalHolidays
	};
}
