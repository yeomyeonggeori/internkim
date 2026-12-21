import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AvailableAppUpdate } from '../../../src/lib/native-shell/app-update';
import type { appUpdateReady as AppUpdateReady } from '../../../src/lib/native-shell/app-update-ready.svelte';
import { offeredAppUpdateOf } from '../../../src/lib/native-shell/app-update-postponed';

let originalState: unknown;
let appUpdateReady: typeof AppUpdateReady;

beforeAll(async () => {
	originalState = Reflect.get(globalThis, '$state');
	Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
	({ appUpdateReady } = await import('../../../src/lib/native-shell/app-update-ready.svelte'));
});

afterAll(() => {
	Reflect.set(globalThis, '$state', originalState);
});

function updateTo(version: string): AvailableAppUpdate {
	return { version, install: async () => {} };
}

describe('the relaunch question after an update installs, asked in order', () => {
	test('answering later with nothing announced postpones nothing', () => {
		appUpdateReady.postpone();
		expect(appUpdateReady.isAnnounced).toBe(false);
		expect(appUpdateReady.postponedVersion).toBeNull();
	});

	test('answering later closes the question and hides the update button for that version', () => {
		appUpdateReady.announce('1.2.0');
		expect(appUpdateReady.isAnnounced).toBe(true);
		appUpdateReady.postpone();
		expect(appUpdateReady.isAnnounced).toBe(false);
		expect(offeredAppUpdateOf(updateTo('1.2.0'), appUpdateReady.postponedVersion)).toBeNull();
	});

	test('asking again for the postponed version keeps its button hidden and offers a newer one', () => {
		appUpdateReady.announce('1.2.0');
		expect(appUpdateReady.isAnnounced).toBe(true);
		expect(offeredAppUpdateOf(updateTo('1.2.0'), appUpdateReady.postponedVersion)).toBeNull();
		expect(offeredAppUpdateOf(updateTo('1.3.0'), appUpdateReady.postponedVersion)?.version).toBe('1.3.0');
	});

	test('dismissing closes the question and keeps the postponed version', () => {
		appUpdateReady.dismiss();
		expect(appUpdateReady.isAnnounced).toBe(false);
		expect(appUpdateReady.postponedVersion).toBe('1.2.0');
	});

	test('a version the menu bar installed is held for the restart without asking in the window', () => {
		appUpdateReady.holdUntilRelaunch('1.3.0');
		expect(appUpdateReady.isAnnounced).toBe(false);
		expect(offeredAppUpdateOf(updateTo('1.3.0'), appUpdateReady.postponedVersion)).toBeNull();
	});
});
