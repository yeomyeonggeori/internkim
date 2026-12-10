import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { addLocalDays, localDateKey, localMonthKey, startOfLocalDay, startOfLocalWeek } from '$lib/local-day';

const sunday = 0;
const monday = 1;
let originalTimeZone = '';

beforeAll(() => {
	originalTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	Bun.env.TZ = 'America/New_York';
	expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(300);
	expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(240);
});

afterAll(() => {
	Bun.env.TZ = originalTimeZone;
});

describe('localDateKey', () => {
	test('writes the device-local day with padded month and day', () => {
		expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
	});

	test('pads the year to four digits', () => {
		const earlyDate = new Date(2000, 5, 7);
		earlyDate.setFullYear(987);
		expect(localDateKey(earlyDate)).toBe('0987-06-07');
	});

	test('names the local day on the days the clock changes', () => {
		expect(localDateKey(new Date(2026, 2, 8, 1, 59))).toBe('2026-03-08');
		expect(localDateKey(new Date(2026, 2, 8, 3, 0))).toBe('2026-03-08');
		expect(localDateKey(new Date(2026, 10, 1, 23, 30))).toBe('2026-11-01');
	});
});

describe('localMonthKey', () => {
	test('counts months from one with a padded month', () => {
		expect(localMonthKey(new Date(2026, 0, 31, 23, 59))).toBe('2026-01');
		expect(localMonthKey(new Date(2026, 11, 1))).toBe('2026-12');
	});

	test('pads the year to four digits', () => {
		const earlyDate = new Date(2000, 5, 7);
		earlyDate.setFullYear(987);
		expect(localMonthKey(earlyDate)).toBe('0987-06');
	});

	test('names the local month across the December and January boundary', () => {
		expect(localMonthKey(new Date(2026, 11, 31, 23, 59))).toBe('2026-12');
		expect(localMonthKey(new Date(2027, 0, 1, 0, 0))).toBe('2027-01');
	});});

describe('startOfLocalDay', () => {
	test('drops the time of day', () => {
		expect(startOfLocalDay(new Date(2026, 5, 16, 12, 30, 45, 500))).toEqual(new Date(2026, 5, 16, 0, 0, 0, 0));
	});
});

describe('addLocalDays', () => {
	test('lands on local midnight across the spring-forward change', () => {
		const shifted = addLocalDays(new Date(2026, 2, 7, 15), 2);
		expect(shifted).toEqual(new Date(2026, 2, 9, 0, 0, 0, 0));
		expect(localDateKey(addLocalDays(new Date(2026, 2, 7), 1))).toBe('2026-03-08');
	});

	test('lands on local midnight across the fall-back change', () => {
		expect(localDateKey(addLocalDays(new Date(2026, 9, 31), 2))).toBe('2026-11-02');
		expect(addLocalDays(new Date(2026, 9, 31), 2).getHours()).toBe(0);
	});

	test('counts backwards over month ends', () => {
		expect(localDateKey(addLocalDays(new Date(2026, 2, 1), -1))).toBe('2026-02-28');
	});
});

describe('startOfLocalWeek', () => {
	test('starts a Sunday week on the Sunday before a Wednesday', () => {
		expect(localDateKey(startOfLocalWeek(new Date(2026, 5, 17, 9), sunday))).toBe('2026-06-14');
	});

	test('starts a Monday week on the Monday before a Wednesday', () => {
		expect(localDateKey(startOfLocalWeek(new Date(2026, 5, 17, 9), monday))).toBe('2026-06-15');
	});

	test('keeps a day that already starts the week', () => {
		expect(localDateKey(startOfLocalWeek(new Date(2026, 5, 14), sunday))).toBe('2026-06-14');
		expect(localDateKey(startOfLocalWeek(new Date(2026, 5, 15), monday))).toBe('2026-06-15');
	});

	test('puts a Sunday at the end of a Monday week', () => {
		expect(localDateKey(startOfLocalWeek(new Date(2026, 5, 14), monday))).toBe('2026-06-08');
	});

	test('crosses the spring-forward change', () => {
		expect(localDateKey(startOfLocalWeek(new Date(2026, 2, 10), sunday))).toBe('2026-03-08');
	});
});
