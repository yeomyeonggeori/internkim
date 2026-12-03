import { BoundedLRUCache, createScopedCache } from '$lib/cache/scoped-cache';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import type { TaskState, TaskSummary } from './task-types';
import {
	clearStoredTaskSnapshot,
	storedTaskBoardSnapshot,
	storedTaskSnapshot,
	storeTaskBoardSnapshot,
	storeTaskSnapshot,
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
const MAX_BOARD_WEEKS = 12;
const MAX_FULL_SCOPES = 4;

const fullByScope = createScopedCache<CachedTask>({ maxEntries: MAX_FULL_SCOPES, ttlMs: MAX_AGE_MS, clearOnSignOut: false });
const boardByScopeWeek = new BoundedLRUCache<CachedTask>(MAX_BOARD_WEEKS);

function scopeKey(scope: string): string {
	return `s:${scope}`;
}

function boardKey(scope: string, boardWeek: string): string {
	return `${scope}\0${boardWeek}`;
}

function isFresh(entry: CachedTask, now: number, generation: number): boolean {
	return entry.generation === generation && now >= entry.savedAt && now - entry.savedAt <= MAX_AGE_MS;
}

function clearInMemoryTasks(): void {
	fullByScope.clear();
	boardByScopeWeek.clear();
}

export function lastSeenTask(scope = '', boardWeek?: string): { state: TaskState | null; summary: TaskSummary | null; savedAt?: number } {
	const now = Date.now();
	const currentGeneration = taskSnapshotGeneration();
	const fullKey = scopeKey(scope);
	let freshFull = fullByScope.get(fullKey);
	if (freshFull && !isFresh(freshFull, now, currentGeneration)) {
		fullByScope.delete(fullKey);
		freshFull = undefined;
	}

	if (boardWeek) {
		const key = boardKey(scope, boardWeek);
		let freshBoard = boardByScopeWeek.get(key);
		if (freshBoard && !isFresh(freshBoard, now, currentGeneration)) {
			boardByScopeWeek.delete(key);
			freshBoard = undefined;
		}
		if (freshBoard && (!freshFull || freshBoard.savedAt > freshFull.savedAt)) {
			return { state: freshBoard.state, summary: freshBoard.summary, savedAt: freshBoard.savedAt };
		}
	}

	if (freshFull) {
		return { state: freshFull.state, summary: freshFull.summary, savedAt: freshFull.savedAt };
	}

	const stored = (boardWeek ? storedTaskBoardSnapshot(scope, boardWeek) : null) ?? storedTaskSnapshot(scope);
	return stored ? { state: stored.state, summary: null, savedAt: stored.savedAt } : { state: null, summary: null };
}

export function rememberTask(state: TaskState, summary: TaskSummary, scope = '', readGeneration = taskSnapshotGeneration()): void {
	const currentGeneration = taskSnapshotGeneration();
	if (!state.peopleReady || readGeneration !== currentGeneration) return;
	const savedAt = Date.now();
	const entry: CachedTask = { scope, state, summary, savedAt, generation: currentGeneration };
	if (state.completeness === 'board') {
		if (state.boardWeek) {
			boardByScopeWeek.set(boardKey(scope, state.boardWeek), entry);
		}
		storeTaskBoardSnapshot(scope, state, savedAt);
	} else {
		fullByScope.set(scopeKey(scope), entry);
		storeTaskSnapshot(scope, state, savedAt);
	}
}

export function forgetLastSeenTask(scope?: string): void {
	if (!scope) {
		clearInMemoryTasks();
	} else {
		fullByScope.delete(scopeKey(scope));
		const prefix = `${scope}\0`;
		for (const key of [...boardByScopeWeek.keys()]) {
			if (key.startsWith(prefix)) boardByScopeWeek.delete(key);
		}
	}
	clearStoredTaskSnapshot(scope);
}

subscribeTaskSnapshotInvalidation(clearInMemoryTasks);
registerSignOutCleanup(() => forgetLastSeenTask());
