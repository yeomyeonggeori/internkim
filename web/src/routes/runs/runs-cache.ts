import { createScopedCache } from '$lib/cache/scoped-cache';
import { CachedRead } from '$lib/cached-read.svelte';
import { fetchInboundMessages } from './llm-calls';
import type { DailyCostScope, DailyCostSummary, PendingApproval, TaskDetail, TaskRunSummary } from './runs-api';

export type RunsSnapshot = {
	taskRuns: TaskRunSummary[];
	totalTaskRunCount: number;
	dailyCostSummaries: DailyCostSummary[];
	dailyCostScope: DailyCostScope | undefined;
};

const inboundMessageLimit = 50;

const snapshotsByScope = createScopedCache<RunsSnapshot>({ maxEntries: 4 });
const approvalsByScope = createScopedCache<PendingApproval[]>({ maxEntries: 4 });
const openedRuns = createScopedCache<TaskRunSummary>({ maxEntries: 16 });
const runDetails = createScopedCache<TaskDetail>({ maxEntries: 8 });

export const inboundMessagesRead = new CachedRead(() => fetchInboundMessages(inboundMessageLimit));

function runKey(scope: string, taskRunID: string): string {
	return scope ? `${scope}\0${taskRunID}` : '';
}

export function getCachedRuns(scope: string): RunsSnapshot | undefined {
	return snapshotsByScope.get(scope);
}

export function setCachedRuns(scope: string, snapshot: RunsSnapshot): void {
	snapshotsByScope.set(scope, snapshot);
}

export function getCachedApprovals(scope: string): PendingApproval[] | undefined {
	return approvalsByScope.get(scope);
}

export function setCachedApprovals(scope: string, approvals: PendingApproval[]): void {
	approvalsByScope.set(scope, approvals);
}

export function getOpenedRun(scope: string, taskRunID: string): TaskRunSummary | undefined {
	return openedRuns.get(runKey(scope, taskRunID));
}

export function setOpenedRun(scope: string, taskRun: TaskRunSummary): void {
	openedRuns.set(runKey(scope, taskRun.taskRunID), taskRun);
}

export function getCachedRunDetail(scope: string, taskRunID: string): TaskDetail | undefined {
	return runDetails.get(runKey(scope, taskRunID));
}

export function setCachedRunDetail(scope: string, detail: TaskDetail): void {
	runDetails.set(runKey(scope, detail.taskRun.taskRunID), detail);
}

export function clearCachedRun(scope: string, taskRunID: string): void {
	openedRuns.delete(runKey(scope, taskRunID));
	runDetails.delete(runKey(scope, taskRunID));
}

export function clearCachedRuns(scope: string): void {
	snapshotsByScope.delete(scope);
	approvalsByScope.delete(scope);
	openedRuns.clear();
	runDetails.clear();
}
