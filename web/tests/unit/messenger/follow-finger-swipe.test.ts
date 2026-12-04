import { describe, expect, test } from 'bun:test';
import { shouldCommitSwipe, velocityOf } from '$lib/components/follow-finger-swipe';

describe('shouldCommitSwipe', () => {
	test('a slow release past halfway finishes the swipe', () => {
		expect(shouldCommitSwipe(0.6, 0)).toBe(true);
	});

	test('a slow release short of halfway springs back', () => {
		expect(shouldCommitSwipe(0.4, 0)).toBe(false);
	});

	test('a quick flick forward finishes the swipe even when short', () => {
		expect(shouldCommitSwipe(0.1, 0.8)).toBe(true);
	});

	test('a quick flick back springs back even when far', () => {
		expect(shouldCommitSwipe(0.9, -0.8)).toBe(false);
	});
});

describe('velocityOf', () => {
	test('measures pixels per millisecond between the first and last sample', () => {
		expect(
			velocityOf([
				{ clientX: 10, time: 0 },
				{ clientX: 50, time: 40 },
				{ clientX: 90, time: 80 }
			])
		).toBe(1);
	});

	test('is zero without samples a few milliseconds apart', () => {
		expect(velocityOf([])).toBe(0);
		expect(velocityOf([{ clientX: 10, time: 5 }])).toBe(0);
		expect(velocityOf([{ clientX: 10, time: 5 }, { clientX: 200, time: 6 }])).toBe(0);
	});
});
