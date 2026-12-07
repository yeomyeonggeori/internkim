export type WallDateTime = {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
};

export type DaySpan = {
	from: string;
	to: string;
};

export type TimeRange = {
	startsAt: string;
	endsAt: string;
};

export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export type Weekday = (typeof weekdays)[number];

export class InvalidMomentError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'InvalidMomentError';
	}
}

const plainDayPattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const clockTimePattern = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;
const explicitOffsetPattern = /(?:Z|[+-]\d{2}:?\d{2})$/i;

const wallDateTimeFormatters = new Map<string, Intl.DateTimeFormat>();

function wallDateTimeFormatterFor(timeZone: string): Intl.DateTimeFormat {
	const cached = wallDateTimeFormatters.get(timeZone);
	if (cached) return cached;
	const created = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	});
	wallDateTimeFormatters.set(timeZone, created);
	return created;
}

function twoDigits(value: number): string {
	return String(value).padStart(2, '0');
}

function asDate(instant: Date | string): Date {
	return instant instanceof Date ? instant : new Date(instant);
}

function wallEpoch(moment: WallDateTime): number {
	return Date.UTC(moment.year, moment.month - 1, moment.day, moment.hour, moment.minute, moment.second);
}

function offsetMilliseconds(timeZone: string, instant: Date): number {
	const asIfUTC = wallEpoch(wallDateTimeIn(instant, timeZone));
	// Formatted wall parts drop sub-second milliseconds, so align epoch to whole seconds.
	return asIfUTC - Math.floor(instant.getTime() / 1000) * 1000;
}

function formatOffset(offsetMs: number): string {
	if (offsetMs === 0) return 'Z';
	const totalMinutes = Math.abs(Math.round(offsetMs / 60_000));
	const hours = twoDigits(Math.floor(totalMinutes / 60));
	const minutes = twoDigits(totalMinutes % 60);
	return `${offsetMs < 0 ? '-' : '+'}${hours}:${minutes}`;
}

export function isValidTimeZone(timeZone: string): boolean {
	if (!timeZone) return false;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone });
		return true;
	} catch (error) {
		if (error instanceof RangeError) return false;
		throw error;
	}
}

export function deviceTimeZone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
}

export function timeZoneOfPerson(
	person: { timeZone?: string } | undefined,
	companyZone: string
): string {
	return person?.timeZone?.trim() || companyZone;
}

export function wallDateTimeIn(instant: Date | string, timeZone: string): WallDateTime {
	const parts = wallDateTimeFormatterFor(timeZone).formatToParts(asDate(instant));
	const read = (type: Intl.DateTimeFormatPartTypes): number =>
		Number(parts.find((part) => part.type === type)?.value ?? Number.NaN);
	return {
		year: read('year'),
		month: read('month'),
		day: read('day'),
		hour: read('hour'),
		minute: read('minute'),
		second: read('second')
	};
}

export function formatWallDate(moment: Pick<WallDateTime, 'year' | 'month' | 'day'>): string {
	return `${String(moment.year).padStart(4, '0')}-${twoDigits(moment.month)}-${twoDigits(moment.day)}`;
}

export function formatWallTime(
	moment: Pick<WallDateTime, 'hour' | 'minute'> & { second?: number },
	includeSeconds = false
): string {
	const base = `${twoDigits(moment.hour)}:${twoDigits(moment.minute)}`;
	return includeSeconds ? `${base}:${twoDigits(moment.second ?? 0)}` : base;
}

export function dayIn(timeZone: string, instant: Date | string): string {
	return formatWallDate(wallDateTimeIn(instant, timeZone));
}

export function dayOfInstant(timeZone: string, instant: string | null | undefined): string {
	if (!instant) return '';
	const parsed = new Date(instant);
	if (Number.isNaN(parsed.getTime())) return '';
	return dayIn(timeZone, parsed);
}

export function timeIn(timeZone: string, instant: Date | string, includeSeconds = false): string {
	return formatWallTime(wallDateTimeIn(instant, timeZone), includeSeconds);
}

export function momentIn(timeZone: string, instant: Date | string): string {
	const moment = asDate(instant);
	if (Number.isNaN(moment.getTime())) return typeof instant === 'string' ? instant : '';
	const offset = offsetMilliseconds(timeZone, moment);
	const wall = new Date(moment.getTime() + offset).toISOString().slice(0, 19);
	return `${wall}${formatOffset(offset)}`;
}

export function isPlainDay(value: string): boolean {
	const match = plainDayPattern.exec(value);
	if (!match) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const probe = new Date(Date.UTC(year, month - 1, day));
	return (
		probe.getUTCFullYear() === year &&
		probe.getUTCMonth() === month - 1 &&
		probe.getUTCDate() === day
	);
}

export function isClockTime(value: string): boolean {
	const match = clockTimePattern.exec(value);
	if (!match) return false;
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	const second = match[3] === undefined ? 0 : Number(match[3]);
	return hour < 24 && minute < 60 && second < 60;
}

export function hasExplicitOffset(written: string): boolean {
	return explicitOffsetPattern.test(written);
}

export function shiftDay(day: string, deltaDays: number): string {
	const match = plainDayPattern.exec(day);
	if (!match) return day;
	const shifted = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
	return shifted.toISOString().slice(0, 10);
}

export function mondayOf(day: string): string {
	const match = plainDayPattern.exec(day);
	if (!match) return day;
	const probe = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
	const daysSinceMonday = (probe.getUTCDay() + 6) % 7;
	return shiftDay(day, -daysSinceMonday);
}

export function weekdayOf(day: string): Weekday {
	const match = plainDayPattern.exec(day);
	if (!match) throw new InvalidMomentError(`${day} is not a calendar date (YYYY-MM-DD)`);
	const probe = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
	return weekdays[probe.getUTCDay()];
}

export function weekdayDateInWeek(day: string, target: Weekday): string {
	const monday = mondayOf(day);
	const targetOffset = (weekdays.indexOf(target) + 6) % 7;
	return shiftDay(monday, targetOffset);
}

export function weekWindow(timeZone: string, now: Date, weekFrom: number, weekTo: number): DaySpan {
	const [earlier, later] = weekFrom <= weekTo ? [weekFrom, weekTo] : [weekTo, weekFrom];
	const thisMonday = mondayOf(dayIn(timeZone, now));
	return {
		from: shiftDay(thisMonday, earlier * 7),
		to: shiftDay(thisMonday, later * 7 + 6)
	};
}

export function instantOfWall(day: string, time: string, timeZone: string): string | undefined {
	if (!isPlainDay(day) || !isClockTime(time)) return undefined;
	const clockParts = time.split(':');
	const normalizedTime = clockParts.length === 2 ? `${time}:00` : time;
	const expectedEpoch = Date.parse(`${day}T${normalizedTime}Z`);
	if (Number.isNaN(expectedEpoch)) return undefined;

	let resolvedEpoch = expectedEpoch;
	for (let attempt = 0; attempt < 3; attempt += 1) {
		const represented = wallDateTimeIn(new Date(resolvedEpoch), timeZone);
		const correction = expectedEpoch - wallEpoch(represented);
		if (correction === 0) return new Date(resolvedEpoch).toISOString();
		resolvedEpoch += correction;
	}

	const resolved = new Date(resolvedEpoch);
	const moment = wallDateTimeIn(resolved, timeZone);
	const expectedSecond = Number(clockParts[2] ?? '0');
	if (
		formatWallDate(moment) !== day ||
		formatWallTime(moment) !== `${clockParts[0]}:${clockParts[1]}` ||
		moment.second !== expectedSecond
	) {
		return undefined;
	}
	return resolved.toISOString();
}

export function instantOfDayStart(timeZone: string, day: string): string {
	if (!isPlainDay(day)) throw new InvalidMomentError(`${day} is not a calendar date (YYYY-MM-DD)`);
	const exact = instantOfWall(day, '00:00:00', timeZone);
	if (exact) return exact;
	// Fallback for rare DST-at-midnight zones where 00:00 is skipped.
	const wall = Date.parse(`${day}T00:00:00.000Z`);
	const guessed = new Date(wall - offsetMilliseconds(timeZone, new Date(wall)));
	return new Date(wall - offsetMilliseconds(timeZone, guessed)).toISOString();
}

export function instantOfDayEnd(timeZone: string, day: string): string {
	if (!isPlainDay(day)) throw new InvalidMomentError(`${day} is not a calendar date (YYYY-MM-DD)`);
	const wall = Date.parse(`${day}T23:59:59.999Z`);
	const guessed = new Date(wall - offsetMilliseconds(timeZone, new Date(wall)));
	return new Date(wall - offsetMilliseconds(timeZone, guessed)).toISOString();
}

export function parseInstantInput(timeZone: string, written: string, endOfDay = false): string {
	const asked = written.trim();
	if (isPlainDay(asked)) {
		return endOfDay ? instantOfDayEnd(timeZone, asked) : instantOfDayStart(timeZone, asked);
	}
	if (plainDayPattern.test(asked)) {
		throw new InvalidMomentError(`${written} is not a valid calendar date`);
	}
	if (!hasExplicitOffset(asked)) {
		throw new InvalidMomentError(
			`${written} is not a date (YYYY-MM-DD) or an ISO 8601 moment with a timezone offset`
		);
	}
	const moment = new Date(asked);
	if (Number.isNaN(moment.getTime())) {
		throw new InvalidMomentError(`${written} is not a date or a moment`);
	}
	return moment.toISOString();
}

function dayWrittenIn(timeZone: string, written: string): string {
	const asked = written.trim();
	return isPlainDay(asked) ? asked : dayIn(timeZone, parseInstantInput(timeZone, asked));
}

export function isMidnightIn(timeZone: string, instant: string): boolean {
	return instant === instantOfDayStart(timeZone, dayIn(timeZone, instant));
}

export function wholeDayStart(timeZone: string, written: string): string {
	return instantOfDayStart(timeZone, dayWrittenIn(timeZone, written));
}

// Half-open [startsAt, endsAt) convention: if the caller already passed an
// exclusive midnight in timeZone, keep it; otherwise advance to midnight after
// the inclusive last day.
export function wholeDayEnd(timeZone: string, written: string): string {
	const asked = written.trim();
	if (!isPlainDay(asked)) {
		const instant = parseInstantInput(timeZone, asked);
		if (isMidnightIn(timeZone, instant)) return instant;
		return instantOfDayStart(timeZone, shiftDay(dayIn(timeZone, instant), 1));
	}
	return instantOfDayStart(timeZone, shiftDay(asked, 1));
}

export function wholeDayRange(timeZone: string, startWritten: string, endWritten: string): TimeRange {
	return {
		startsAt: wholeDayStart(timeZone, startWritten),
		endsAt: wholeDayEnd(timeZone, endWritten)
	};
}

export function inclusiveEndDay(timeZone: string, exclusiveEndInstant: string): string {
	const endDay = dayOfInstant(timeZone, exclusiveEndInstant);
	return endDay ? shiftDay(endDay, -1) : '';
}

export function isTheSameMoment(held: string, written: string): boolean {
	return Date.parse(held) === Date.parse(written);
}
