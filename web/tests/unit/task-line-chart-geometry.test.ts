import { describe, expect, test } from 'bun:test';
import { buildTaskLineChartData, buildTaskLineXAxisTicks, defaultTaskLineChartLayout, taskLineXForIndex } from '../../src/routes/task/report/task-line-chart-geometry';

describe('flow line chart geometry', () => {
	test('builds aligned chart data from labels and series values', () => {
		const data = buildTaskLineChartData({
			labels: ['월', '화'],
			currentValues: [5, 8, 13],
			previousValues: [3]
		});

		expect(data).toEqual([
			{ index: 0, label: '월', current: 5, previous: 3 },
			{ index: 1, label: '화', current: 8, previous: 0 },
			{ index: 2, label: '3', current: 13, previous: 0 }
		]);
	});

	test('keeps weekly x-axis labels aligned with plotted point positions', () => {
		expect(taskLineXForIndex(0, 7)).toBe(defaultTaskLineChartLayout.plotLeft);
		expect(taskLineXForIndex(6, 7)).toBe(defaultTaskLineChartLayout.chartWidth - defaultTaskLineChartLayout.plotRight);
		expect(taskLineXForIndex(3, 7)).toBe(372);
		expect(buildTaskLineXAxisTicks(7, false, 390)).toEqual([0, 1, 2, 3, 4, 5, 6]);
	});

	test('reduces monthly x-axis ticks on narrow viewports', () => {
		expect(buildTaskLineXAxisTicks(30, true, 720).length).toBe(30);
		expect(buildTaskLineXAxisTicks(30, true, 390)).toEqual([0, 5, 10, 15, 20, 25, 29]);
	});
});
