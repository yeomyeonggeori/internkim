import type { DayOff } from '$lib/company/days-off-contract';

export type CalendarHolidayLocale = 'ko' | 'en';

export type CalendarHoliday = {
	id: string;
	title: string;
	date: string;
	source: DayOff['source'];
	readOnly: true;
	color: string;
};

export const holidayColor = '#dc2626';

export function calendarHolidayOf(day: DayOff, country: string, locale: CalendarHolidayLocale): CalendarHoliday {
	const title = holidayTitleOf(day, country, locale);
	return {
		id: `holiday:${day.source}:${day.date}:${title}`,
		title,
		date: day.date,
		source: day.source,
		readOnly: true,
		color: holidayColor
	};
}

function holidayTitleOf({ name, englishName }: DayOff, country: string, locale: CalendarHolidayLocale): string {
	if (!englishName) return name;
	return country === 'KR' && locale === 'ko' ? name : englishName;
}
