import { describe, expect, test } from 'bun:test';
import type { Component } from 'svelte';
import { createLazyComponent, createLazyModule } from '../../../src/lib/lazy/lazy-module';

describe('createLazyModule', () => {
	test('deduplicates concurrent loads and caches the resolved value synchronously', async () => {
		let calls = 0;
		let finish!: (value: { answer: number }) => void;
		const lazy = createLazyModule(() => {
			calls += 1;
			return new Promise<{ answer: number }>((resolve) => {
				finish = resolve;
			});
		});

		expect(lazy.isLoaded()).toBe(false);
		expect(lazy.current()).toBeUndefined();

		const first = lazy.load();
		const second = lazy.load();
		expect(calls).toBe(1);

		finish({ answer: 42 });
		const [a, b] = await Promise.all([first, second]);

		expect(a).toEqual({ answer: 42 });
		expect(b).toBe(a);
		expect(lazy.isLoaded()).toBe(true);
		expect(lazy.current()).toBe(a);
		expect(await lazy.load()).toBe(a);
		expect(calls).toBe(1);
	});

	test('recovers cleanly after a load rejection so subsequent attempts retry', async () => {
		let calls = 0;
		const lazy = createLazyModule(async () => {
			calls += 1;
			if (calls === 1) throw new Error('chunk fetch failed');
			return 'ready';
		});

		await expect(lazy.load()).rejects.toThrow('chunk fetch failed');
		expect(lazy.isLoaded()).toBe(false);
		expect(lazy.current()).toBeUndefined();

		expect(await lazy.load()).toBe('ready');
		expect(lazy.isLoaded()).toBe(true);
		expect(lazy.current()).toBe('ready');
		expect(calls).toBe(2);
	});

	test('preload warms the cache without surfacing unhandled rejections', async () => {
		let calls = 0;
		const lazy = createLazyModule(async () => {
			calls += 1;
			if (calls === 1) throw new Error('offline');
			return 'warm';
		});

		lazy.preload();
		await Promise.resolve();
		await Promise.resolve();

		expect(calls).toBe(1);
		expect(lazy.isLoaded()).toBe(false);
		expect(await lazy.load()).toBe('warm');
		expect(calls).toBe(2);
	});
});

describe('createLazyComponent', () => {
	test('unwraps the default Svelte component export and exposes synchronous peek', async () => {
		const FakeComponent = (() => {}) as unknown as Component<{ title: string }>;
		const lazy = createLazyComponent(async () => ({ default: FakeComponent }));

		expect(lazy.current()).toBeUndefined();
		const resolved = await lazy.load();
		expect(resolved).toBe(FakeComponent);
		expect(lazy.current()).toBe(FakeComponent);
	});
});
