import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createInFlightPreload, createPersistentCache } from '../../../src/lib/cache/persistent-cache';

class MemoryStorage implements Storage {
	private map = new Map<string, string>();
	get length(): number {
		return this.map.size;
	}
	clear(): void {
		this.map.clear();
	}
	getItem(key: string): string | null {
		return this.map.get(key) ?? null;
	}
	key(index: number): string | null {
		return [...this.map.keys()][index] ?? null;
	}
	removeItem(key: string): void {
		this.map.delete(key);
	}
	setItem(key: string, value: string): void {
		this.map.set(key, value);
	}
}

describe('createPersistentCache', () => {
	const originalWindow = globalThis.window;
	let storage: MemoryStorage;

	beforeEach(() => {
		storage = new MemoryStorage();
		Object.defineProperty(globalThis, 'window', {
			value: { localStorage: storage },
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		Object.defineProperty(globalThis, 'window', {
			value: originalWindow,
			configurable: true,
			writable: true
		});
	});

	test('hydrates values persisted by an earlier instance and isolates keys', () => {
		let clock = 1000;
		const writer = createPersistentCache<{ name: string }>({
			storagePrefix: 'test.persist.v1.',
			clearOnSignOut: false,
			now: () => clock
		});
		writer.set('alice@example.com', { name: 'Alice' });

		const reader = createPersistentCache<{ name: string }>({
			storagePrefix: 'test.persist.v1.',
			clearOnSignOut: false,
			now: () => clock + 500
		});
		expect(reader.get('alice@example.com')).toEqual({ name: 'Alice' });
		expect(reader.get('bob@example.com')).toBeUndefined();
	});

	test('expires entries past ttlMs and prunes oldest entries beyond maxEntries', () => {
		let clock = 1000;
		const cache = createPersistentCache<number>({
			storagePrefix: 'test.ttl.v1.',
			maxEntries: 2,
			ttlMs: 5000,
			clearOnSignOut: false,
			now: () => clock
		});
		cache.set('a', 1);
		clock = 2000;
		cache.set('b', 2);
		clock = 3000;
		cache.set('c', 3);

		expect(storage.length).toBe(2);
		expect(cache.get('a')).toBeUndefined();
		expect(cache.get('b')).toBe(2);
		expect(cache.get('c')).toBe(3);

		clock = 10_000;
		expect(cache.get('b')).toBeUndefined();
		expect(cache.get('c')).toBeUndefined();
	});

	test('drops malformed entries failing validation and clears owned keys only', () => {
		storage.setItem('unrelated.key', 'keep-me');
		storage.setItem('test.valid.v1.bad', JSON.stringify({ v: 1, savedAt: 1000, value: { wrong: true } }));

		const cache = createPersistentCache<{ ok: true }>({
			storagePrefix: 'test.valid.v1.',
			clearOnSignOut: false,
			validate: (raw) => (raw && typeof raw === 'object' && 'ok' in raw ? (raw as { ok: true }) : null),
			now: () => 2000
		});
		expect(cache.get('bad')).toBeUndefined();
		expect(storage.getItem('test.valid.v1.bad')).toBeNull();

		cache.set('good', { ok: true });
		cache.clear();
		expect(cache.get('good')).toBeUndefined();
		expect(storage.getItem('unrelated.key')).toBe('keep-me');
	});
});

describe('createInFlightPreload', () => {
	test('coalesces concurrent calls and removes completed requests', async () => {
		const preload = createInFlightPreload<string>({ clearOnSignOut: false });
		let calls = 0;
		const deferred = Promise.withResolvers<string>();

		const first = preload.start('scope-1', () => {
			calls += 1;
			return deferred.promise;
		});
		const second = preload.start('scope-1', () => {
			calls += 1;
			return Promise.resolve('duplicate');
		});

		expect(calls).toBe(1);
		expect(preload.current('scope-1')).toBe(first);
		expect(second).toBe(first);

		deferred.resolve('result');
		expect(await first).toBe('result');
		expect(preload.current('scope-1')).toBeUndefined();
	});
});
