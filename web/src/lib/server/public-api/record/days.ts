import {
	dayIn,
	dayOfInstant,
	inclusiveEndDay,
	instantOfDayEnd,
	instantOfDayStart,
	InvalidMomentError,
	isPlainDay,
	isTheSameMoment,
	momentIn,
	parseInstantInput,
	shiftDay,
	weekdayDateInWeek,
	weekdayOf,
	weekWindow,
	wholeDayEnd,
	wholeDayStart,
	type DaySpan,
	type Weekday
} from '$lib/time';
import { InputRefused } from '../refusal';

export type DayWindow = DaySpan;

export { dayIn, dayOfInstant, inclusiveEndDay, isTheSameMoment, momentIn, weekdayOf, weekWindow };

export function dayShifted(day: string, days: number): string {
	return shiftDay(day, days);
}

export function isADay(written: string): boolean {
	return isPlainDay(written);
}

function withRefusal<T>(work: () => T): T {
	try {
		return work();
	} catch (thrown) {
		if (thrown instanceof InvalidMomentError) throw new InputRefused(thrown.message);
		throw thrown;
	}
}

export function instantOfDay(timezone: string, day: string, endOfDay = false): string {
	return withRefusal(() => (endOfDay ? instantOfDayEnd(timezone, day) : instantOfDayStart(timezone, day)));
}

export function instantWritten(timezone: string, written: string, endOfDay = false): string {
	return withRefusal(() => parseInstantInput(timezone, written, endOfDay));
}

export function startWritten(timezone: string, written: string, isWholeDay: boolean): string {
	return withRefusal(() => (isWholeDay ? wholeDayStart(timezone, written) : parseInstantInput(timezone, written)));
}

export function endWritten(timezone: string, written: string, isWholeDay: boolean): string {
	return withRefusal(() =>
		isWholeDay ? wholeDayEnd(timezone, written) : parseInstantInput(timezone, written, true)
	);
}

export function assertWeekdayMatches(
	fieldName: string,
	day: string,
	expectedWeekday: Weekday | undefined
): void {
	if (!expectedWeekday || !day) return;
	const actual = withRefusal(() => weekdayOf(day));
	if (actual === expectedWeekday) return;
	const corrected = weekdayDateInWeek(day, expectedWeekday);
	throw new InputRefused(
		`${fieldName} ${day} falls on ${actual}, not ${expectedWeekday} (${expectedWeekday} of that week is ${corrected})`
	);
}
