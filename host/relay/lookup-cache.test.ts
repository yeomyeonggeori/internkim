import { describe, expect, test } from 'bun:test';
import { LookupCache } from './lookup-cache';

describe('LookupCache', () => {
	test('caches values within TTL, expires after TTL, and bounds total entries', async () => {
		let now = 1_000;
		const calls: string[] = [];
		const cache = new LookupCache<string | null>(
			async (key) => {
				calls.push(key);
				return key === 'missing' ? null : `${key}@example.test`;
			},
			{ ttlMilliseconds: 30_000, maxEntries: 2, now: () => now }
		);

		expect(await cache.get('m1')).toBe('m1@example.test');
		expect(await cache.get('m1')).toBe('m1@example.test');
		expect(await cache.get('missing')).toBeNull();
		expect(await cache.get('missing')).toBeNull();
		expect(calls).toEqual(['m1', 'missing']);

		// Adding a 3rd entry evicts the oldest ('m1').
		expect(await cache.get('m2')).toBe('m2@example.test');
		expect(await cache.get('m1')).toBe('m1@example.test');
		expect(calls).toEqual(['m1', 'missing', 'm2', 'm1']);

		// Advancing past TTL re-fetches.
		now += 30_001;
		expect(await cache.get('m1')).toBe('m1@example.test');
		expect(calls).toEqual(['m1', 'missing', 'm2', 'm1', 'm1']);
	});

	test('deduplicates concurrent lookups, ignores stale writes after invalidation, and does not cache failures', async () => {
		let reads = 0;
		let release: (value: string) => void = () => undefined;
		const cache = new LookupCache<string>(async (key) => {
			reads += 1;
			if (key === 'flaky' && reads === 1) throw new Error('boom');
			if (key === 'flaky') return 'recovered';
			if (key === 'racing' && reads === 3) {
				return new Promise<string>((resolve) => {
					release = resolve;
				});
			}
			return `fresh-${reads}`;
		});

		await expect(cache.get('flaky')).rejects.toThrow('boom');
		expect(await cache.get('flaky')).toBe('recovered');
		expect(reads).toBe(2);

		const concurrent = Promise.all([cache.get('racing'), cache.get('racing')]);
		expect(reads).toBe(3);
		cache.forgetAll();
		release('stale');
		expect(await concurrent).toEqual(['stale', 'stale']);

		// Stale in-flight value must not have populated the cache after forgetAll().
		expect(await cache.get('racing')).toBe('fresh-4');
		expect(reads).toBe(4);
	});

	test('skips caching values rejected by shouldCache and forgets individual keys on demand', async () => {
		let connected = false;
		let password = 'v1';
		let reads = 0;
		const cache = new LookupCache<{ password: string } | null>(
			async (key) => {
				reads += 1;
				if (key === 'm1' && !connected) return null;
				return { password };
			},
			{ ttlMilliseconds: 30_000, shouldCache: (account) => account !== null }
		);

		// Negative results are never cached, so connecting an account takes effect immediately.
		expect(await cache.get('m1')).toBeNull();
		expect(reads).toBe(1);
		connected = true;
		expect(await cache.get('m1')).toEqual({ password: 'v1' });
		expect(reads).toBe(2);

		// Positive results are cached until forgotten.
		expect(await cache.get('m1')).toEqual({ password: 'v1' });
		expect(reads).toBe(2);

		password = 'v2';
		cache.forget('m1');
		expect(await cache.get('m1')).toEqual({ password: 'v2' });
		expect(reads).toBe(3);
	});
});
