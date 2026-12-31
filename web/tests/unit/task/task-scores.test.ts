import { describe, expect, test } from 'bun:test';
import { scoreOfDistances, scorePeriodsOf } from '../../../src/lib/task/task-scores';

describe('the score of five periods', () => {
	test('is one hundred at a steady pace', () => {
		expect(scoreOfDistances([3, 3, 3, 3, 3])).toBeCloseTo(100);
	});

	test('weights the most recent period highest', () => {
		expect(Math.round(scoreOfDistances([3, 0, 0, 0, 0]))).toBe(115);
		expect(Math.round(scoreOfDistances([0, 0, 0, 0, 3]))).toBe(85);
	});

	test('is zero without completed work', () => {
		expect(scoreOfDistances([0, 0, 0, 0, 0])).toBe(0);
	});
});

test('each period shows how its part of the score came about', () => {
	const periods = scorePeriodsOf([4, 2, 0, 0, 0]);

	expect(periods.map((period) => period.completedDistance)).toEqual([4, 2, 0, 0, 0]);
	expect(periods[0]).toMatchObject({ periodIndex: 0, cumulativeAverage: 1.2, weight: 1.5 });
	expect(periods[0].unitScore).toBeCloseTo(3.333, 3);
	expect(periods[0].weightedScore).toBeCloseTo(76.923, 3);
});
