import { BoundedLRUCache } from '$lib/cache/scoped-cache';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import { taskWindowKey, type TaskWindow } from '$lib/task/task-window';
import type { TaskState, TaskSummary } from './task-types';
import {
	clearStoredTaskSnapshot,
	storedTaskWindowSnapshot,
	storeTaskWindowSnapshot,
	subscribeTaskSnapshotInvalidation,
	taskSnapshotGeneration
} from './task-snapshot-storage';

type CachedTask = {
	scope: string;
	state: TaskState;
	summary: TaskSummary;
	savedAt: number;
	generation: number;
};

const MAX_AGE_MS = 86_400_000;
const MAX_WINDOWS = 12;

const byScopeWindow = new BoundedLRUCache<CachedTask>(MAX_WINDOWS);

function scopeWindowKey(scope: string, windowKey: string): string {
	return `${scope}\0${windowKey}`;
}

function isFresh(entry: CachedTask, now: number, generation: number): boolean {
	return entry.generation === generation && now >= entry.savedAt && now - entry.savedAt <= MAX_AGE_MS;
}

function clearInMemoryTasks(): void {
	byScopeWindow.clear();
}

export function lastSeenTask(scope: string, window: TaskWindow): { state: TaskState | null; summary: TaskSummary | null; savedAt?: number } {
	const windowKey = taskWindowKey(window);
	const key = scopeWindowKey(scope, windowKey);
	const remembered = byScopeWindow.get(key);
	if (remembered && isFresh(remembered, Date.now(), taskSnapshotGeneration())) {
		return { state: remembered.state, summary: remembered.summary, savedAt: remembered.savedAt };
	}
	if (remembered) byScopeWindow.delete(key);
	const stored = storedTaskWindowSnapshot(scope, windowKey);
	return stored ? { state: stored.state, summary: null, savedAt: stored.savedAt } : { state: null, summary: null };
}

export function rememberTask(state: TaskState, summary: TaskSummary, scope = '', readGeneration = taskSnapshotGeneration()): void {
	const currentGeneration = taskSnapshotGeneration();
	if (!state.peopleReady || readGeneration !== currentGeneration) return;
	const savedAt = Date.now();
	byScopeWindow.set(scopeWindowKey(scope, taskWindowKey(state.window)), { scope, state, summary, savedAt, generation: currentGeneration });
	storeTaskWindowSnapshot(scope, state, savedAt);
}

export function forgetLastSeenTask(scope?: string): void {
	if (!scope) {
		clearInMemoryTasks();
	} else {
		const prefix = `${scope}\0`;
		for (const key of [...byScopeWindow.keys()]) {
			if (key.startsWith(prefix)) byScopeWindow.delete(key);
		}
	}
	clearStoredTaskSnapshot(scope);
}

subscribeTaskSnapshotInvalidation(clearInMemoryTasks);
registerSignOutCleanup(() => forgetLastSeenTask());
