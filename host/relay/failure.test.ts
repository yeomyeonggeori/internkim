import { describe, expect, test } from 'bun:test';
import { doublingDelayMilliseconds } from './failure';

describe('doublingDelayMilliseconds', () => {
	test('applies bounded jitter across exponential backoff steps including at the ceiling', () => {
		expect(doublingDelayMilliseconds(1, 500, 30_000, 0.25, () => 0)).toBe(375);
		expect(doublingDelayMilliseconds(1, 500, 30_000, 0.25, () => 1)).toBe(500);
		expect(doublingDelayMilliseconds(3, 500, 30_000, 0.25, () => 0)).toBe(1_500);
		expect(doublingDelayMilliseconds(3, 500, 30_000, 0.25, () => 1)).toBe(2_000);
		expect(doublingDelayMilliseconds(20, 500, 30_000, 0.25, () => 0)).toBe(22_500);
		expect(doublingDelayMilliseconds(20, 500, 30_000, 0.25, () => 1)).toBe(30_000);
	});
});
