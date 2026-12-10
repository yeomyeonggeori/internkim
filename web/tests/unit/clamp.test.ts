import { describe, expect, test } from 'bun:test';
import { clamp } from '$lib/clamp';

describe('clamp', () => {
	test('keeps a value inside the range', () => {
		expect(clamp(5, 0, 10)).toBe(5);
	});

	test('pulls a value back to the nearest bound', () => {
		expect(clamp(-3, 0, 10)).toBe(0);
		expect(clamp(42, 0, 10)).toBe(10);
	});

	test('lets the maximum win when the range is inverted', () => {
		expect(clamp(5, 10, 0)).toBe(0);
	});

	test('passes NaN through', () => {
		expect(clamp(Number.NaN, 0, 10)).toBeNaN();
	});
});
