import { createPersistentCache } from '$lib/cache/persistent-cache';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import type { OrgGroup, UserRecord } from '$lib/organization/types';

type LastSeenDirectory = { records: UserRecord[]; groups: OrgGroup[]; representativeID: string };

const snapshots = createPersistentCache<LastSeenDirectory>({
	storagePrefix: 'internkim.org.directory.v1.',
	maxEntries: 4,
	ttlMs: 24 * 60 * 60 * 1000,
	clearOnSignOut: false,
	validate(raw): LastSeenDirectory | null {
		if (!raw || typeof raw !== 'object') return null;
		const directory = raw as Partial<LastSeenDirectory>;
		if (!Array.isArray(directory.records) || !Array.isArray(directory.groups) || typeof directory.representativeID !== 'string') {
			return null;
		}
		return {
			records: directory.records,
			groups: directory.groups,
			representativeID: directory.representativeID
		};
	}
});

export function lastSeenDirectory(scope: string): LastSeenDirectory | null {
	return scope ? (snapshots.get(scope) ?? null) : null;
}

export function rememberDirectory(scope: string, directory: LastSeenDirectory): void {
	if (scope) snapshots.set(scope, directory);
}

export function forgetLastSeenDirectory(): void {
	snapshots.clear();
}

registerSignOutCleanup(forgetLastSeenDirectory);
