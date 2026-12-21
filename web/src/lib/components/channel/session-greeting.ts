export type DayPeriod = 'morning' | 'afternoon' | 'evening';

export function dayPeriodOf(hour: number): DayPeriod {
	if (hour < 12) return 'morning';
	if (hour < 18) return 'afternoon';
	return 'evening';
}
