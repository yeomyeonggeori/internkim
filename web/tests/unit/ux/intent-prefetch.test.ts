import { describe, expect, test } from 'bun:test';
import { createIntentPrefetch } from '../../../src/lib/ux/intent-prefetch';

describe('createIntentPrefetch', () => {
	test('debounces rapid hover schedules so only the settled item prefetches', async () => {
		const prefetched: string[] = [];
		const controller = createIntentPrefetch<string>((key) => prefetched.push(key), { delayMs: 25 });

		controller.schedule('row-1');
		controller.schedule('row-2');
		controller.schedule('row-3');
		expect(prefetched).toEqual([]);

		await new Promise((resolve) => setTimeout(resolve, 45));
		expect(prefetched).toEqual(['row-3']);
	});

	test('cancels a scheduled prefetch when the pointer leaves before dwell completes', async () => {
		const prefetched: string[] = [];
		const controller = createIntentPrefetch<string>((key) => prefetched.push(key), { delayMs: 30 });

		controller.schedule('row-1');
		controller.cancel();

		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(prefetched).toEqual([]);
	});

	test('fires immediately on focus/touchstart and clears any pending hover timer', async () => {
		const prefetched: string[] = [];
		const controller = createIntentPrefetch<string>((key) => prefetched.push(key), { delayMs: 40 });

		controller.schedule('row-1');
		controller.immediate('row-2');
		expect(prefetched).toEqual(['row-2']);

		await new Promise((resolve) => setTimeout(resolve, 60));
		expect(prefetched).toEqual(['row-2']);
	});
});
