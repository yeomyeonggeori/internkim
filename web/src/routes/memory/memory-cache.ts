import { createScopedCache } from '$lib/cache/scoped-cache';
import type { ListedCircle } from '$lib/data-room/schemas';
import type { MemoryFactsResponse } from './memory-facts-api';
import type { MemorySchedule } from './memory-schedule-api';

export type MemorySnapshot = {
	memory: MemoryFactsResponse;
	circles: ListedCircle[];
};

export type ScheduleListSnapshot = {
	schedules: MemorySchedule[];
	totalCount: number;
	pageSize: number;
};

const snapshotsByScope = createScopedCache<MemorySnapshot>({ maxEntries: 4 });
const scheduleListsByScope = createScopedCache<ScheduleListSnapshot>({ maxEntries: 4 });

export function getCachedMemory(scope: string): MemorySnapshot | undefined {
	return snapshotsByScope.get(scope);
}

export function setCachedMemory(scope: string, snapshot: MemorySnapshot): void {
	snapshotsByScope.set(scope, snapshot);
}

export function clearCachedMemory(scope?: string): void {
	if (!scope) {
		snapshotsByScope.clear();
		return;
	}
	snapshotsByScope.delete(scope);
}

export function getCachedScheduleList(scope: string): ScheduleListSnapshot | undefined {
	return scheduleListsByScope.get(scope);
}

export function setCachedScheduleList(scope: string, snapshot: ScheduleListSnapshot): void {
	scheduleListsByScope.set(scope, snapshot);
}

export function clearCachedScheduleList(scope: string): void {
	scheduleListsByScope.delete(scope);
}
