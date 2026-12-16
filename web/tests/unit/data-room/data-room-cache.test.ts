import { beforeEach, describe, expect, test } from 'bun:test';
import { runSignOutCleanups } from '../../../src/lib/sign-out-cleanup';
import { readableForSeconds } from '../../../src/lib/file-store/address';
import {
	clearDataRoomCache,
	getCachedSignedURL,
	getDataRoomSnapshot,
	setCachedSignedURL,
	setDataRoomSnapshot
} from '../../../src/routes/data-room/data-room-cache';

describe('data room SWR and signed URL cache', () => {
	beforeEach(() => clearDataRoomCache());

	test('stores overview snapshots per workspace scope and clears on sign-out', async () => {
		setDataRoomSnapshot('scope-a', { room: null, documents: [], company: null });
		expect(getDataRoomSnapshot('scope-a')).toBeDefined();
		expect(getDataRoomSnapshot('scope-b')).toBeUndefined();

		await runSignOutCleanups();
		expect(getDataRoomSnapshot('scope-a')).toBeUndefined();
	});

	test('caches a signed document address for half its lifetime and forgets it afterward', () => {
		const start = 1_000_000;
		setCachedSignedURL('scope-a', 'doc-1', 'report.pdf', 'https://example.com/signed-1', start);
		expect(getCachedSignedURL('scope-a', 'doc-1', 'report.pdf', start + 60_000)).toBe('https://example.com/signed-1');
		expect(getCachedSignedURL('scope-a', 'doc-1', 'other.pdf', start + 60_000)).toBeUndefined();
		expect(getCachedSignedURL('scope-b', 'doc-1', 'report.pdf', start + 60_000)).toBeUndefined();
		expect(getCachedSignedURL('scope-a', 'doc-1', 'report.pdf', start + (readableForSeconds * 1000) / 2 - 1)).toBe('https://example.com/signed-1');
		expect(getCachedSignedURL('scope-a', 'doc-1', 'report.pdf', start + (readableForSeconds * 1000) / 2)).toBeUndefined();
	});
});
