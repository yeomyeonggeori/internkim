import { afterEach, describe, expect, test } from 'bun:test';
import { checkCooldownMs, keepMemberPicture, pictureSourceOf } from '$lib/profile/keep-member-picture';

const originalStorage = globalThis.localStorage;
const originalFetch = globalThis.fetch;

function storageHolding(entries: Record<string, string>) {
	const map = new Map(Object.entries(entries));
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => { map.set(key, value); },
		removeItem: (key: string) => { map.delete(key); },
		clear: () => { map.clear(); },
		key: (index: number) => [...map.keys()][index] ?? null,
		get length() { return map.size; }
	} as Storage;
}

describe('keepMemberPicture', () => {
	afterEach(() => {
		Object.defineProperty(globalThis, 'localStorage', { value: originalStorage, configurable: true, writable: true });
		globalThis.fetch = originalFetch;
	});

	test('skips checking when the normalized email was checked within the 24-hour cooldown', async () => {
		let fetchCalls = 0;
		globalThis.fetch = (async () => {
			fetchCalls += 1;
			throw new Error('fetch should not be called during cooldown');
		}) as unknown as typeof fetch;

		const now = 1_700_000_000_000;
		Object.defineProperty(globalThis, 'localStorage', {
			value: storageHolding({
				'internkim.member-picture-checked-at': JSON.stringify({ 'sample@example.com': now - checkCooldownMs + 1_000 })
			}),
			configurable: true,
			writable: true
		});

		await keepMemberPicture('  Sample@Example.com ', now);
		expect(fetchCalls).toBe(0);
	});

	test('does not permanently lock out once the 24-hour cooldown expires even if already answered', async () => {
		const now = 1_700_000_000_000;
		Object.defineProperty(globalThis, 'localStorage', {
			value: storageHolding({
				'internkim.member-picture-answered': 'sample@example.com:abc123',
				'internkim.member-picture-checked-at': JSON.stringify({ 'sample@example.com': now - checkCooldownMs })
			}),
			configurable: true,
			writable: true
		});

		await expect(keepMemberPicture('sample@example.com', now)).rejects.toThrow();
	});

	test('does not skip for an email that has no recent check entry', async () => {
		const now = 1_700_000_000_000;
		Object.defineProperty(globalThis, 'localStorage', {
			value: storageHolding({
				'internkim.member-picture-answered': 'sample@example.com:abc123',
				'internkim.member-picture-checked-at': JSON.stringify({ 'other@example.com': now - 1_000 })
			}),
			configurable: true,
			writable: true
		});

		await expect(keepMemberPicture('sample@example.com', now)).rejects.toThrow();
	});
});

describe('pictureSourceOf', () => {
	test('keeps the current picture of whichever account answered with one', () => {
		expect(
			pictureSourceOf([
				{ readable: '', listing: 'unlisted' },
				{ readable: 'https://example.com/face.png', listing: 'with-picture' }
			])
		).toEqual({ kind: 'messenger', readable: 'https://example.com/face.png' });
	});

	test('draws a picture for someone whose current account has none, even beside an old account', () => {
		expect(pictureSourceOf([{ readable: '', listing: 'without-picture' }])).toEqual({ kind: 'drawn' });
		expect(
			pictureSourceOf([
				{ readable: '', listing: 'without-picture' },
				{ readable: '', listing: 'unlisted' }
			])
		).toEqual({ kind: 'drawn' });
		expect(pictureSourceOf([])).toEqual({ kind: 'drawn' });
	});

	test('draws nothing when a picture the messenger lists could not be read', () => {
		expect(pictureSourceOf([{ readable: '', listing: 'with-picture' }])).toEqual({ kind: 'unread' });
		expect(
			pictureSourceOf([
				{ readable: '', listing: 'without-picture' },
				{ readable: '', listing: 'with-picture' }
			])
		).toEqual({ kind: 'unread' });
	});

	test('draws nothing when no account could be found in the messenger list', () => {
		expect(pictureSourceOf([{ readable: '', listing: 'unlisted' }])).toEqual({ kind: 'unread' });
	});
});
