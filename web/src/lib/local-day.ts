export function localMonthKey(date: Date): string {
	const year = String(date.getFullYear()).padStart(4, '0');
	const month = String(date.getMonth() + 1).padStart(2, '0');
	return `${year}-${month}`;
}

export function localDateKey(date: Date): string {
	const day = String(date.getDate()).padStart(2, '0');
	return `${localMonthKey(date)}-${day}`;
}

export function startOfLocalDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function addLocalDays(date: Date, dayCount: number): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayCount, 0, 0, 0, 0);
}

export function startOfLocalWeek(date: Date, firstWeekday: number): Date {
	const daysSinceWeekStart = (date.getDay() - firstWeekday + 7) % 7;
	return addLocalDays(date, -daysSinceWeekStart);
}
