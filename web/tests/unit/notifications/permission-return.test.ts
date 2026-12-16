import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import type { Reachability } from '$lib/notifications/reachability';

const realSubscribe = { ...(await import('../../../src/lib/notifications/subscribe')) };
const realNativeDevice = { ...(await import('../../../src/lib/notifications/native-device')) };

let isNative = false;
let nativeReach: Reachability = 'blocked';
let heldReach: Reachability = 'blocked';
let startedReach: Promise<Reachability> = Promise.resolve('on');
let startedCount = 0;

mock.module('../../../src/lib/notifications/subscribe', () => ({
	...realSubscribe,
	reachability: async () => heldReach,
	startBeingReached: () => {
		startedCount += 1;
		return startedReach;
	}
}));

mock.module('../../../src/lib/notifications/native-device', () => ({
	...realNativeDevice,
	hasNativePush: () => isNative,
	nativeReachability: async () => nativeReach
}));

const { reachAfterReturning, whenThePersonReturns } = await import('../../../src/lib/notifications/permission-return');

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;
const originalNotification = Reflect.get(globalThis, 'Notification');

function browserPermission(permission: NotificationPermission): void {
	Reflect.set(globalThis, 'Notification', { permission });
}

beforeEach(() => {
	isNative = false;
	nativeReach = 'blocked';
	heldReach = 'blocked';
	startedReach = Promise.resolve('on');
	startedCount = 0;
});

afterEach(() => {
	Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true, writable: true });
	Object.defineProperty(globalThis, 'document', { value: originalDocument, configurable: true, writable: true });
	Reflect.set(globalThis, 'Notification', originalNotification);
});

afterAll(() => {
	mock.module('../../../src/lib/notifications/subscribe', () => realSubscribe);
	mock.module('../../../src/lib/notifications/native-device', () => realNativeDevice);
});

describe('the reach after the person returns from the device settings', () => {
	test('an app now allowed turns notifications on', async () => {
		isNative = true;
		nativeReach = 'on';
		expect(await reachAfterReturning()).toBe('on');
		expect(startedCount).toBe(1);
	});

	test('a browser now allowed turns notifications on', async () => {
		browserPermission('granted');
		expect(await reachAfterReturning()).toBe('on');
		expect(startedCount).toBe(1);
	});

	test('a device still refusing is only read, never asked', async () => {
		isNative = true;
		expect(await reachAfterReturning()).toBe('blocked');
		browserPermission('denied');
		isNative = false;
		expect(await reachAfterReturning()).toBe('blocked');
		browserPermission('default');
		heldReach = 'off';
		expect(await reachAfterReturning()).toBe('off');
		expect(startedCount).toBe(0);
	});

	test('a return while the last one is still answering is left alone', async () => {
		browserPermission('granted');
		const { promise, resolve } = Promise.withResolvers<Reachability>();
		startedReach = promise;
		const first = reachAfterReturning();
		expect(await reachAfterReturning()).toBeNull();
		resolve('on');
		expect(await first).toBe('on');
		expect(startedCount).toBe(1);
	});
});

describe('noticing the person come back', () => {
	function standInPage(): { page: EventTarget & { visibilityState: string }; frame: EventTarget } {
		const page = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
		const frame = new EventTarget();
		Object.defineProperty(globalThis, 'document', { value: page, configurable: true, writable: true });
		Object.defineProperty(globalThis, 'window', { value: frame, configurable: true, writable: true });
		return { page, frame };
	}

	test('hears the page becoming visible and the window gaining focus, until stopped', () => {
		const { page, frame } = standInPage();
		let returns = 0;
		const stop = whenThePersonReturns(() => (returns += 1));
		page.dispatchEvent(new Event('visibilitychange'));
		expect(returns).toBe(0);
		page.visibilityState = 'visible';
		page.dispatchEvent(new Event('visibilitychange'));
		frame.dispatchEvent(new Event('focus'));
		expect(returns).toBe(2);
		stop();
		page.dispatchEvent(new Event('visibilitychange'));
		frame.dispatchEvent(new Event('focus'));
		expect(returns).toBe(2);
	});
});
