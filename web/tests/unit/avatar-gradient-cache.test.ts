import { afterEach, describe, expect, test } from 'bun:test';
import {
	BoundedLRUCache,
	bucketGradientSize,
	cachedGradientCanvas,
	clearGradientAvatarCache,
	gradientAvatarCacheSize,
	gradientCacheKey
} from '../../src/lib/avatar-gradient/cache';

afterEach(() => {
	clearGradientAvatarCache();
});

describe('BoundedLRUCache', () => {
	test('evicts the least-recently-used key when full and promotes accessed entries', () => {
		const cache = new BoundedLRUCache<string>(2);
		cache.set('a', 'first');
		cache.set('b', 'second');
		expect(cache.get('a')).toBe('first');
		cache.set('c', 'third');

		expect(cache.get('b')).toBeUndefined();
		expect(cache.get('a')).toBe('first');
		expect(cache.get('c')).toBe('third');
		expect(cache.size).toBe(2);
	});
});

describe('gradient avatar bitmap cache', () => {
	test('buckets requested sizes and normalizes seed keys', () => {
		expect(bucketGradientSize(24)).toBe(64);
		expect(bucketGradientSize(64)).toBe(64);
		expect(bucketGradientSize(80)).toBe(96);
		expect(bucketGradientSize(128)).toBe(128);
		expect(bucketGradientSize(180)).toBe(192);
		expect(bucketGradientSize(300)).toBe(256);
		expect(gradientCacheKey('sample@example.com', 64, 'mesh')).toBe(
			gradientCacheKey('sample@example.com', 64, 'mesh')
		);
	});

	test('renders once per unique (seed, bucketedSize, pattern) and reuses the cached canvas', () => {
		const hadDocument = 'document' in globalThis;
		const originalDocument = Reflect.get(globalThis, 'document');
		Reflect.set(globalThis, 'document', {
			createElement: () => ({
				width: 0,
				height: 0,
				getContext: () => ({})
			})
		});
		try {
			let renders = 0;
			const fakeRender = () => {
				renders += 1;
			};

			const first = cachedGradientCanvas('sample@example.com', 'mesh', 32, fakeRender);
			const second = cachedGradientCanvas('sample@example.com', 'mesh', 48, fakeRender);
			const larger = cachedGradientCanvas('sample@example.com', 'mesh', 120, fakeRender);
			const dither = cachedGradientCanvas('sample@example.com', 'dither', 32, fakeRender);

			expect(first).not.toBeNull();
			expect(second).toBe(first);
			expect(larger).not.toBe(first);
			expect(dither).not.toBe(first);
			expect(renders).toBe(3);
			expect(gradientAvatarCacheSize()).toBe(3);
		} finally {
			if (hadDocument) Reflect.set(globalThis, 'document', originalDocument);
			else Reflect.deleteProperty(globalThis, 'document');
		}
	});
});
