import type { TaskReportTrend } from '$lib/task/task-report-contract';
import type { TaskLineTrend, TaskReportCopy, TaskReportSectionLabel, TaskTrendSection } from './task-report-types';

type BuildTrendSectionInput = {
	id: TaskTrendSection['id'];
	labels: TaskReportSectionLabel;
	emptyLabel: string;
	copy: TaskReportCopy;
	trend: TaskReportTrend;
};

export function buildTrendSection(input: BuildTrendSectionInput): TaskTrendSection {
	const trend = lineTrendOf(input.trend, input.id, input.copy);
	const maxValue = Math.max(1, ...trend.currentValues, ...trend.previousValues);

	return {
		id: input.id,
		chartKind: 'lineComparison',
		title: input.labels.title,
		description: input.labels.description,
		unit: trend.unit,
		total: trend.currentTotal,
		maxValue,
		averageValue: 0,
		alertValue: trend.currentTotal - trend.previousTotal,
		emptyLabel: input.emptyLabel,
		teamAverageLabel: input.copy.teamAverageLabel,
		memberScrollHint: input.copy.memberScrollHint,
		items: [],
		rows: [],
		trend
	};
}

function lineTrendOf({ currentKm, previousKm }: TaskReportTrend, id: TaskTrendSection['id'], copy: TaskReportCopy): TaskLineTrend {
	const dayCount = Math.max(currentKm.length, previousKm.length);
	const values = {
		currentValues: heldToTheLastDay(currentKm, dayCount),
		previousValues: heldToTheLastDay(previousKm, dayCount),
		currentTotal: currentKm.at(-1) ?? 0,
		previousTotal: previousKm.at(-1) ?? 0,
		unit: 'km'
	};
	const dayNumbers = Array.from({ length: dayCount }, (_, index) => String(index + 1));
	if (id === 'monthlyDistanceTrend') {
		return {
			...values,
			labels: dayNumbers,
			currentLabel: copy.currentMonthTrend,
			previousLabel: copy.previousMonthTrend,
			labelTemplate: copy.monthlyDayLabelTemplate
		};
	}
	return {
		...values,
		labels: copy.weekdays.length === dayCount ? copy.weekdays : dayNumbers,
		currentLabel: copy.currentWeekTrend,
		previousLabel: copy.previousWeekTrend
	};
}

function heldToTheLastDay(runningTotals: number[], dayCount: number): number[] {
	const total = runningTotals.at(-1) ?? 0;
	return Array.from({ length: dayCount }, (_, index) => runningTotals[index] ?? total);
}
