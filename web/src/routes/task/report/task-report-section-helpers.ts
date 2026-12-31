import { taskDefinitionLabel } from '../task-workspace-model';
import type { TaskLineTrend } from './task-report-types';

export function percentage(value: number, total: number): number {
	if (total <= 0) return 0;
	return Math.round((value / total) * 100);
}

export function emptyTrend(unit: string): TaskLineTrend {
	return {
		labels: [],
		currentLabel: '',
		previousLabel: '',
		currentValues: [],
		previousValues: [],
		currentTotal: 0,
		previousTotal: 0,
		unit
	};
}

export function distancesByLabel(distances: { name: string; distanceKm: number }[], etcLabel: string): Map<string, number> {
	const byLabel = new Map<string, number>();
	for (const { name, distanceKm } of distances) {
		const label = taskDefinitionLabel(name || null, etcLabel);
		byLabel.set(label, (byLabel.get(label) ?? 0) + distanceKm);
	}
	return byLabel;
}

export function typeIndex(typeName: string, typeOrder: string[]): number {
	const index = typeOrder.indexOf(typeName);
	return index === -1 ? typeOrder.length : index;
}

export function sortedTypeDistances(typeDistances: Map<string, number>, typeOrder: string[]): [string, number][] {
	return Array.from(typeDistances.entries())
		.filter(([, value]) => value > 0)
		.sort((left, right) => {
			const valueDifference = right[1] - left[1];
			if (valueDifference !== 0) return valueDifference;
			return typeIndex(left[0], typeOrder) - typeIndex(right[0], typeOrder);
		});
}
