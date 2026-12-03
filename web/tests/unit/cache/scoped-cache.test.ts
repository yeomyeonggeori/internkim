import { describe, expect, test } from 'bun:test';
import { BoundedLRUCache, createScopedCache, createTTLFetchMemo } from '$lib/cache/scoped-cache';
import { runSignOutCleanups } from '$lib/sign-out-cleanup';

describe('BoundedLRUCache', () => {
	test('evicts the least recently used entry and promotes accessed keys', () => {
		const cache = new BoundedLRUCache<number>(2);
		cache.set('a', 1);
		cache.set('b', 2);
		expect(cache.get('a')).toBe(1);
		cache.set('c', 3);
		expect(cache.get('b')).toBeUndefined();
		expect(cache.get('a')).toBe(1);
		expect(cache.get('c')).toBe(3);
	});
});

describe('createScopedCache', () => {
	test('respects TTL expiry and clears on sign-out', async () => {
		let clock = 1_000;
		const cache = createScopedCache<string>({ maxEntries: 2, ttlMs: 500, now: () => clock });
		cache.set('scope-a', 'hello');
		expect(cache.get('scope-a')).toBe('hello');
		clock += 500;
		expect(cache.get('scope-a')).toBeUndefined();

		cache.set('scope-b', 'world');
		await runSignOutCleanups();
		expect(cache.get('scope-b')).toBeUndefined();
	});
});

describe('createTTLFetchMemo', () => {
	test('deduplicates concurrent loads, isolates scopes, and discards invalidated in-flight writes', async () => {
		let clock = 1_000;
		const memo = createTTLFetchMemo<{ items: string[] }>({
			ttlMs: 10_000,
			clone: (value) => ({ items: [...value.items] }),
			now: () => clock
		});

		let loads = 0;
		let releaseFirst: (() => void) | undefined;
		const firstLoader = () =>
			new Promise<{ items: string[] }>((resolve) => {
				loads += 1;
				releaseFirst = () => resolve({ items: ['a'] });
			});

		const first = memo.getOrLoad('company-a', firstLoader);
		const second = memo.getOrLoad('company-a', firstLoader);
		expect(loads).toBe(1);
		releaseFirst?.();
		const [r1, r2] = await Promise.all([first, second]);
		r1.items.push('mutated');
		expect(r2.items).toEqual(['a']);
		expect((await memo.getOrLoad('company-a', async () => ({ items: ['fresh'] }))).items).toEqual(['a']);

		// Different company scope gets its own entry.
		expect((await memo.getOrLoad('company-b', async () => ({ items: ['b'] }))).items).toEqual(['b']);

		// Invalidation during in-flight fetch discards stale write.
		let releaseStale: (() => void) | undefined;
		const stalePromise = memo.getOrLoad(
			'company-c',
			() =>
				new Promise<{ items: string[] }>((resolve) => {
					releaseStale = () => resolve({ items: ['stale'] });
				})
		);
		memo.invalidate();
		releaseStale?.();
		expect((await stalePromise).items).toEqual(['stale']);
		expect((await memo.getOrLoad('company-c', async () => ({ items: ['fresh'] }))).items).toEqual(['fresh']);
	});
});
