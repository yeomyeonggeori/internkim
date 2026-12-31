import { holidayDatesBetween, type RecurringHoliday } from '$lib/attendance/company-holiday-dates';
import type { DayOff } from '$lib/company/days-off-contract';
import {
	countryCodeOf,
	yearsBetween,
	type NationalHoliday,
	type NationalHolidayProvider
} from '$lib/server/national-holidays';

export type CompanyHolidayRecord = RecurringHoliday & { title: string };

export function companyDaysOff(holidays: CompanyHolidayRecord[], from: string, to: string): DayOff[] {
	return holidays.flatMap((holiday) =>
		holidayDatesBetween(holiday, from, to).map((date): DayOff => ({ date, name: holiday.title, source: 'company' }))
	);
}

export async function nationalDaysOff(
	provider: NationalHolidayProvider,
	country: string,
	from: string,
	to: string
): Promise<DayOff[]> {
	const countryCode = countryCodeOf(country);
	const byYear = await Promise.all(yearsBetween(from, to).map((year) => provider.holidays(countryCode, year)));
	return byYear
		.flat()
		.filter((holiday) => holiday.date >= from && holiday.date < to)
		.map(nationalDayOff);
}

function nationalDayOff({ date, name, localName }: NationalHoliday): DayOff {
	return {
		date,
		name: localName || name,
		...(name ? { englishName: name } : {}),
		source: 'national'
	};
}

export function inDateOrder(daysOff: DayOff[]): DayOff[] {
	return daysOff.toSorted((left, right) => left.date.localeCompare(right.date) || left.name.localeCompare(right.name));
}
