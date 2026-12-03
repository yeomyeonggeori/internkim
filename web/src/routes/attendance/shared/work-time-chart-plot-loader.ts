import type { Component } from 'svelte';
import { createLazyComponent } from '$lib/lazy';

type WorkTimeChartPlot = Component<Record<string, unknown>>;

const workTimeChartPlot = createLazyComponent(
	() => import('./work-time-chart-plot.svelte') as Promise<{ default: WorkTimeChartPlot }>
);

export function loadedWorkTimeChartPlot(): WorkTimeChartPlot | undefined {
	return workTimeChartPlot.current();
}

export function loadWorkTimeChartPlot(): Promise<WorkTimeChartPlot> {
	return workTimeChartPlot.load();
}
