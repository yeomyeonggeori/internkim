import { createScopedCache } from '$lib/cache/scoped-cache';
import type { DailyCostScope, DailyCostSummary, TaskRunSummary } from './runs-api';

export type RunsSnapshot = {
	taskRuns: TaskRunSummary[];
	totalTaskRunCount: number;
	dailyCostSummaries: DailyCostSummary[];
	dailyCostScope: DailyCostScope | undefined;
	isAdmin: boolean;
};

const snapshotsByScope = createScopedCache<RunsSnapshot>({ maxEntries: 4 });

export function getCachedRuns(scope: string): RunsSnapshot | undefined {
	return snapshotsByScope.get(scope);
}

export function setCachedRuns(scope: string, snapshot: RunsSnapshot): void {
	snapshotsByScope.set(scope, snapshot);
}

export function clearCachedRuns(scope?: string): void {
	if (!scope) {
		snapshotsByScope.clear();
		return;
	}
	snapshotsByScope.delete(scope);
}
