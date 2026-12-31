import { readDaysOff } from '$lib/company/days-off';

export async function attendanceHolidayDates(firstDay: string, lastDay: string): Promise<Set<string>> {
	const { daysOff, missesNationalHolidays } = await readDaysOff({ firstDay, lastDay });
	if (missesNationalHolidays) throw new Error('the source of public holidays did not answer');
	return new Set(daysOff.map((day) => day.date));
}
