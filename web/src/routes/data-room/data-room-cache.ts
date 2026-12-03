import { BoundedLRUCache, createScopedCache } from '$lib/cache/scoped-cache';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import type { z } from 'zod';
import type { DataRoomDocument } from '$lib/data-room/browser';
import type { DataRoomCompany } from '$lib/data-room/company';
import type { dataRoomGetResultSchema } from '$lib/data-room/schemas';

export type DataRoomSnapshot = {
	room: z.infer<typeof dataRoomGetResultSchema> | null;
	documents: DataRoomDocument[];
	company: DataRoomCompany | null;
};

type CachedSignedURL = {
	url: string;
	expiresAt: number;
};

const MAX_SCOPES = 4;
const MAX_SIGNED_URLS = 64;
const SIGNED_URL_TTL_MS = 5 * 60 * 1000;

const snapshotsByScope = createScopedCache<DataRoomSnapshot>({ maxEntries: MAX_SCOPES, clearOnSignOut: false });
const signedURLs = new BoundedLRUCache<CachedSignedURL>(MAX_SIGNED_URLS);

function signedURLKey(scope: string, documentID: string, derivedFileName?: string): string {
	return `${scope}\0${documentID}\0${derivedFileName ?? ''}`;
}

export function getDataRoomSnapshot(scope: string): DataRoomSnapshot | undefined {
	return snapshotsByScope.get(scope);
}

export function setDataRoomSnapshot(scope: string, snapshot: DataRoomSnapshot): void {
	snapshotsByScope.set(scope, snapshot);
}

export function clearDataRoomSnapshot(scope: string): void {
	if (!scope) return;
	snapshotsByScope.delete(scope);
	const prefix = `${scope}\0`;
	for (const key of [...signedURLs.keys()]) {
		if (key.startsWith(prefix)) signedURLs.delete(key);
	}
}

export function getCachedSignedURL(scope: string, documentID: string, derivedFileName?: string, now = Date.now()): string | undefined {
	const key = signedURLKey(scope, documentID, derivedFileName);
	const entry = signedURLs.get(key);
	if (!entry) return undefined;
	if (now >= entry.expiresAt) {
		signedURLs.delete(key);
		return undefined;
	}
	return entry.url;
}

export function setCachedSignedURL(
	scope: string,
	documentID: string,
	derivedFileName: string | undefined,
	url: string,
	now = Date.now()
): void {
	signedURLs.set(signedURLKey(scope, documentID, derivedFileName), { url, expiresAt: now + SIGNED_URL_TTL_MS });
}

export function clearDataRoomCache(): void {
	snapshotsByScope.clear();
	signedURLs.clear();
}

registerSignOutCleanup(clearDataRoomCache);
