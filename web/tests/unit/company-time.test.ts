import { describe, expect, test } from 'bun:test';
import { companyDateOf, companyTimeOf, isValidTimeZone } from '../../src/lib/company-time';

describe('companyDateOf', () => {
	test('reads the day the company was on, not the UTC day', () => {
		expect(companyDateOf(new Date('2026-08-31T23:30:00.000Z'), 'Asia/Seoul')).toBe('2026-09-01');
		expect(companyDateOf(new Date('2026-08-31T23:30:00.000Z'), 'UTC')).toBe('2026-08-31');
	});
});

describe('companyTimeOf', () => {
	test('writes midnight as 00:00 rather than 24:00', () => {
		expect(companyTimeOf(new Date('2026-08-31T15:00:00.000Z'), 'Asia/Seoul')).toBe('00:00');
	});

	test('keeps the clock at 24 hours', () => {
		expect(companyTimeOf(new Date('2026-09-01T10:05:00.000Z'), 'Asia/Seoul')).toBe('19:05');
	});
});

describe('isValidTimeZone', () => {
	test('separates a real zone from a made up one', () => {
		expect(isValidTimeZone('Asia/Seoul')).toBe(true);
		expect(isValidTimeZone('Asia/Atlantis')).toBe(false);
	});
});
