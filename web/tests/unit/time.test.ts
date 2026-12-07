import { describe, expect, test } from 'bun:test';
import {
	dayIn,
	inclusiveEndDay,
	instantOfDayEnd,
	instantOfDayStart,
	instantOfWall,
	InvalidMomentError,
	isPlainDay,
	isValidTimeZone,
	momentIn,
	mondayOf,
	parseInstantInput,
	shiftDay,
	timeIn,
	timeZoneOfPerson,
	wallDateTimeIn,
	weekdayDateInWeek,
	weekdayOf,
	weekWindow,
	wholeDayEnd,
	wholeDayRange
} from '../../src/lib/time';

describe('canonical time primitives', () => {
	test('formats wall date, time, and offset moment in any IANA timezone', () => {
		const instant = new Date('2026-12-06T15:00:00.000Z');
		expect(wallDateTimeIn(instant, 'Asia/Seoul')).toEqual({
			year: 2026,
			month: 12,
			day: 7,
			hour: 0,
			minute: 0,
			second: 0
		});
		expect(dayIn('Asia/Seoul', instant)).toBe('2026-12-07');
		expect(timeIn('Asia/Seoul', instant)).toBe('00:00');
		expect(timeIn('Asia/Seoul', instant, true)).toBe('00:00:00');
		expect(momentIn('Asia/Seoul', instant)).toBe('2026-12-07T00:00:00+09:00');
		expect(momentIn('UTC', instant)).toBe('2026-12-06T15:00:00Z');
		expect(momentIn('America/Los_Angeles', instant)).toBe('2026-12-06T07:00:00-08:00');
	});

	test('shifts calendar dates across month and leap-year boundaries', () => {
		expect(shiftDay('2026-11-30', 7)).toBe('2026-12-07');
		expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30');
		expect(shiftDay('2024-02-28', 1)).toBe('2024-02-29');
		expect(shiftDay('2026-02-28', 1)).toBe('2026-03-01');
	});

	test('resolves exact Gregorian weekdays and same-week target weekdays', () => {
		expect(weekdayOf('2026-12-01')).toBe('Tue');
		expect(weekdayOf('2026-12-07')).toBe('Mon');
		expect(weekdayOf('2026-12-08')).toBe('Tue');
		expect(weekdayOf('2026-12-09')).toBe('Wed');
		expect(mondayOf('2026-12-01')).toBe('2026-11-30');
		expect(mondayOf('2026-12-08')).toBe('2026-12-07');
		expect(weekdayDateInWeek('2026-12-08', 'Mon')).toBe('2026-12-07');
		expect(weekdayDateInWeek('2026-12-08', 'Sun')).toBe('2026-12-13');
	});

	test('computes Monday-to-Sunday week windows in the requested timezone', () => {
		const tuesdaySeoul = new Date('2026-12-01T04:32:00.000Z');
		expect(weekWindow('Asia/Seoul', tuesdaySeoul, 0, 0)).toEqual({ from: '2026-11-30', to: '2026-12-06' });
		expect(weekWindow('Asia/Seoul', tuesdaySeoul, 1, 1)).toEqual({ from: '2026-12-07', to: '2026-12-13' });
	});

	test('converts whole-day ranges cleanly between inclusive days and half-open [start, end)', () => {
		const range = wholeDayRange('Asia/Seoul', '2026-12-07', '2026-12-09');
		expect(range).toEqual({
			startsAt: '2026-12-06T15:00:00.000Z',
			endsAt: '2026-12-09T15:00:00.000Z'
		});
		expect(dayIn('Asia/Seoul', range.startsAt)).toBe('2026-12-07');
		expect(inclusiveEndDay('Asia/Seoul', range.endsAt)).toBe('2026-12-09');
		// Passing an already-exclusive midnight must stay idempotent.
		expect(wholeDayEnd('Asia/Seoul', '2026-12-10T00:00:00+09:00')).toBe('2026-12-09T15:00:00.000Z');
	});

	test('rejects ambiguous offset-less datetimes and impossible calendar dates', () => {
		expect(isPlainDay('2026-02-29')).toBe(false);
		expect(isPlainDay('2024-02-29')).toBe(true);
		expect(() => parseInstantInput('Asia/Seoul', '2026-12-07T09:00:00')).toThrow(InvalidMomentError);
		expect(() => parseInstantInput('Asia/Seoul', '2026-02-30')).toThrow(InvalidMomentError);
		expect(parseInstantInput('Asia/Seoul', '2026-12-07T09:00:00+09:00')).toBe('2026-12-07T00:00:00.000Z');
	});

	test('handles DST transitions and nonexistent spring-forward wall times', () => {
		expect(instantOfWall('2026-03-08', '02:30', 'America/New_York')).toBeUndefined();
		expect(instantOfWall('2026-03-07', '23:59:59', 'America/New_York')).toBe('2026-03-08T04:59:59.000Z');
		expect(instantOfDayStart('America/New_York', '2026-03-08')).toBe('2026-03-08T05:00:00.000Z');
		expect(instantOfDayEnd('America/New_York', '2026-03-08')).toBe('2026-03-09T03:59:59.999Z');
	});

	test('prefers a person timezone over the company timezone when set', () => {
		expect(timeZoneOfPerson({ timeZone: 'America/Los_Angeles' }, 'Asia/Seoul')).toBe('America/Los_Angeles');
		expect(timeZoneOfPerson({ timeZone: '' }, 'Asia/Seoul')).toBe('Asia/Seoul');
		expect(timeZoneOfPerson(undefined, 'Asia/Seoul')).toBe('Asia/Seoul');
		expect(isValidTimeZone('Asia/Seoul')).toBe(true);
		expect(isValidTimeZone('Mars/Olympus')).toBe(false);
	});
});
