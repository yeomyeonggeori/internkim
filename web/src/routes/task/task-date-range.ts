export type TaskDateParts = {
	year?: string;
	month: string;
	day: string;
};

export function taskDateParts(date: string | undefined, currentYear: number): TaskDateParts | undefined {
	if (!date) return undefined;
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	if (!match) return undefined;
	const [, year = '', month = '', day = ''] = match;
	return {
		year: Number(year) === currentYear ? undefined : year,
		month,
		day
	};
}

export function taskDateText(parts: TaskDateParts): string {
	return [parts.year, parts.month, parts.day].filter(Boolean).join('/');
}

export function taskDateRangeParts(
	startDate: string | undefined,
	endDate: string | undefined,
	currentYear: number
): TaskDateParts[] {
	const dates = startDate === endDate ? [startDate] : [startDate, endDate];
	return dates
		.map((date) => taskDateParts(date, currentYear))
		.filter((date): date is TaskDateParts => date !== undefined);
}

export type TaskMoment = { iso: string; day: string; exact: string };

export function taskMomentOf(instant: string | undefined, locale: string, now: Date): TaskMoment | undefined {
	if (!instant) return undefined;
	const moment = new Date(instant);
	if (Number.isNaN(moment.getTime())) return undefined;
	const showsYear = moment.getFullYear() !== now.getFullYear();
	return {
		iso: moment.toISOString(),
		day: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', ...(showsYear ? { year: 'numeric' } : {}) }).format(moment),
		exact: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(moment)
	};
}

export function taskDayMomentOf(dateISO: string, locale: string, now: Date): TaskMoment | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateISO);
	if (!match) return undefined;
	const [, year, month, day] = match.map(Number);
	const moment = new Date(year, month - 1, day);
	const showsYear = year !== now.getFullYear();
	return {
		iso: dateISO,
		day: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', ...(showsYear ? { year: 'numeric' } : {}) }).format(moment),
		exact: new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(moment)
	};
}

export function taskLongDateText(dateISO: string | undefined, locale: string): string {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateISO ?? '');
	if (!match) return '';
	const [, year, month, day] = match.map(Number);
	return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(year, month - 1, day));
}

export function taskShortDateRangeText(startDate: string | undefined, endDate: string | undefined, currentYear: number): string {
	return taskDateRangeParts(startDate, endDate, currentYear).map(taskDateText).join(' – ');
}

export function taskDateRangeText(startDate: string | undefined, endDate: string | undefined): string {
	return [startDate, endDate].filter(Boolean).join(' — ');
}
