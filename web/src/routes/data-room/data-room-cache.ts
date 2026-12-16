import { BoundedLRUCache } from '$lib/cache/scoped-cache';
import { createInFlightPreload, createPersistentCache } from '$lib/cache/persistent-cache';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import { readableForSeconds } from '$lib/file-store/address';
import type { z } from 'zod';
import type { DataRoomDocument } from '$lib/data-room/browser';
import type { DataRoomCompany } from '$lib/data-room/company';
import type { dataRoomGetResultSchema } from '$lib/data-room/schemas';

export type DataRoomRoom = z.infer<typeof dataRoomGetResultSchema>;

export type DataRoomSnapshot = {
	room: DataRoomRoom | null;
	documents: DataRoomDocument[];
	company: DataRoomCompany | null;
};

type CachedSignedURL = {
	url: string;
	expiresAt: number;
};

const MAX_SCOPES = 4;
const MAX_SIGNED_URLS = 64;
const SIGNED_URL_TTL_MS = (readableForSeconds * 1000) / 2;

const snapshotsByScope = createPersistentCache<DataRoomSnapshot>({
	storagePrefix: 'internkim.data-room.snapshot.v1.',
	maxEntries: MAX_SCOPES,
	ttlMs: 24 * 60 * 60 * 1000,
	clearOnSignOut: false,
	validate(stored): DataRoomSnapshot | null {
		if (!stored || typeof stored !== 'object') return null;
		const snapshot = stored as Partial<DataRoomSnapshot>;
		if (!Array.isArray(snapshot.documents)) return null;
		return {
			room: snapshot.room ?? null,
			documents: snapshot.documents,
			company: snapshot.company ?? null
		};
	}
});
const signedURLs = new BoundedLRUCache<CachedSignedURL>(MAX_SIGNED_URLS);
export const dataRoomReads = {
	room: createInFlightPreload<DataRoomRoom>({ clearOnSignOut: false }),
	documents: createInFlightPreload<DataRoomDocument[]>({ clearOnSignOut: false }),
	company: createInFlightPreload<DataRoomCompany>({ clearOnSignOut: false })
};

function forgetReads(scope?: string): void {
	for (const reads of Object.values(dataRoomReads)) reads.invalidate(scope);
}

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
	forgetReads(scope);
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
	forgetReads();
}

registerSignOutCleanup(clearDataRoomCache);
