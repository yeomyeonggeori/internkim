export type TaskLineChartTrend = {
	labels: string[];
	currentValues: number[];
	previousValues: number[];
};

export type TaskLineChartDatum = {
	index: number;
	label: string;
	current: number;
	previous: number;
};

export type TaskLineChartLayout = {
	chartWidth: number;
	chartHeight: number;
	plotLeft: number;
	plotRight: number;
	plotTop: number;
	plotBottom: number;
};

export const defaultTaskLineChartLayout: TaskLineChartLayout = {
	chartWidth: 720,
	chartHeight: 320,
	plotLeft: 42,
	plotRight: 18,
	plotTop: 12,
	plotBottom: 42
};

export function buildTaskLineChartData(trend: TaskLineChartTrend): TaskLineChartDatum[] {
	const pointCount = Math.max(trend.labels.length, trend.currentValues.length, trend.previousValues.length);
	return Array.from({ length: pointCount }, (_, index) => ({
		index,
		label: trend.labels[index] ?? String(index + 1),
		current: trend.currentValues[index] ?? 0,
		previous: trend.previousValues[index] ?? 0
	}));
}

export function buildTaskLineXAxisTicks(pointCount: number, isMonthlyChart: boolean, viewportWidth: number, chartWidth = defaultTaskLineChartLayout.chartWidth): number[] {
	if (!isMonthlyChart || pointCount <= 7) return Array.from({ length: pointCount }, (_, index) => index);
	if (canShowEveryMonthlyTick(pointCount, viewportWidth, chartWidth)) return Array.from({ length: pointCount }, (_, index) => index);

	const approximateTickCount = Math.max(2, Math.floor((viewportWidth || chartWidth) / 44));
	const step = Math.max(1, Math.ceil((pointCount - 1) / Math.max(1, approximateTickCount - 1)));
	const ticks = Array.from({ length: pointCount }, (_, index) => index).filter((index) => index === 0 || index === pointCount - 1 || index % step === 0);
	return Array.from(new Set(ticks));
}

export function canShowEveryMonthlyTick(pointCount: number, viewportWidth: number, chartWidth = defaultTaskLineChartLayout.chartWidth): boolean {
	const availableWidth = viewportWidth || chartWidth;
	return availableWidth / Math.max(1, pointCount) >= 18;
}

export function taskLineXForIndex(index: number, pointCount: number, layout = defaultTaskLineChartLayout): number {
	const plotWidth = taskLinePlotWidth(layout);
	if (pointCount <= 1) return layout.plotLeft + plotWidth / 2;
	return layout.plotLeft + (index / (pointCount - 1)) * plotWidth;
}

export function taskLinePlotWidth(layout = defaultTaskLineChartLayout): number {
	return layout.chartWidth - layout.plotLeft - layout.plotRight;
}
