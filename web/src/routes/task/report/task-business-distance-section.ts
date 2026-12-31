import type { TaskReport } from '$lib/task/task-report-contract';
import { distancesByLabel, emptyTrend, percentage } from './task-report-section-helpers';
import type { TaskBusinessDistanceSection, TaskReportCopy, TaskReportDefinitions, TaskReportSectionLabel } from './task-report-types';

type BuildBusinessDistanceSectionInput = {
	id: TaskBusinessDistanceSection['id'];
	labels: TaskReportSectionLabel;
	emptyLabel: string;
	copy: TaskReportCopy;
	businesses: TaskReport['businesses'];
	definitions: TaskReportDefinitions;
};

export function buildBusinessDistanceSection(input: BuildBusinessDistanceSectionInput): TaskBusinessDistanceSection {
	const labelled = distancesByLabel(input.businesses, input.copy.etcLabel);
	const entries = sortedBusinessDistances([...labelled], input.definitions.categories);
	const total = entries.reduce((sum, [, value]) => sum + value, 0);
	const maxValue = Math.max(1, ...entries.map(([, value]) => value));

	return {
		id: input.id,
		chartKind: 'donut',
		title: input.labels.title,
		description: input.labels.description,
		unit: 'km',
		total,
		maxValue,
		averageValue: 0,
		alertValue: 0,
		emptyLabel: input.emptyLabel,
		teamAverageLabel: input.copy.teamAverageLabel,
		memberScrollHint: input.copy.memberScrollHint,
		rows: [],
		trend: emptyTrend('km'),
		items: entries.map(([label, value]) => ({
			label,
			description: '',
			value,
			percent: percentage(value, total),
			tone: 'business'
		}))
	};
}

function sortedBusinessDistances(businessDistances: [string, number][], businessOrder: string[]): [string, number][] {
	return businessDistances.toSorted((left, right) => {
		const orderDifference = businessIndex(left[0], businessOrder) - businessIndex(right[0], businessOrder);
		if (orderDifference !== 0) return orderDifference;

		const valueDifference = right[1] - left[1];
		if (valueDifference !== 0) return valueDifference;

		return left[0].localeCompare(right[0]);
	});
}

function businessIndex(businessName: string, businessOrder: string[]): number {
	const index = businessOrder.indexOf(businessName);
	return index === -1 ? businessOrder.length : index;
}
