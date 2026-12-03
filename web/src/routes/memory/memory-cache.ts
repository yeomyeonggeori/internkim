import { createScopedCache } from '$lib/cache/scoped-cache';
import type { ListedCircle } from '$lib/data-room/schemas';
import type { MemoryFactsResponse } from './memory-facts-api';

export type MemorySnapshot = {
	memory: MemoryFactsResponse;
	circles: ListedCircle[];
};

const snapshotsByScope = createScopedCache<MemorySnapshot>({ maxEntries: 4 });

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
