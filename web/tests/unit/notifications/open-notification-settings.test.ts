import { afterEach, describe, expect, test } from 'bun:test';
import {
	canOpenNotificationSettings,
	macNotificationSettingsURL,
	openNotificationSettings
} from '$lib/notifications/open-notification-settings';

type Invocation = { command: string; args: unknown };

const originalWindow = globalThis.window;
const originalIsTauri = Reflect.get(globalThis, 'isTauri');

function insideTheApp(platform: string, invocations: Invocation[]): void {
	Object.defineProperty(globalThis, 'window', {
		value: {
			__TAURI_INTERNALS__: {
				invoke: async (command: string, args: unknown) => {
					invocations.push({ command, args });
					return null;
				}
			},
			__TAURI_OS_PLUGIN_INTERNALS__: { platform }
		},
		configurable: true,
		writable: true
	});
	Reflect.set(globalThis, 'isTauri', true);
}

function inTheBrowser(): void {
	Object.defineProperty(globalThis, 'window', { value: {}, configurable: true, writable: true });
	Reflect.set(globalThis, 'isTauri', false);
}

afterEach(() => {
	Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
	Reflect.set(globalThis, 'isTauri', originalIsTauri);
});

describe('opening the device notification settings', () => {
	for (const platform of ['ios', 'android']) {
		test(`the ${platform} app opens its own settings page`, async () => {
			const invocations: Invocation[] = [];
			insideTheApp(platform, invocations);
			expect(canOpenNotificationSettings()).toBe(true);
			await openNotificationSettings();
			expect(invocations.map((invocation) => invocation.command)).toEqual(['plugin:attendance-widget|open_settings']);
		});
	}

	test('the Mac app opens the notification pane of System Settings for this app', async () => {
		const invocations: Invocation[] = [];
		insideTheApp('macos', invocations);
		expect(canOpenNotificationSettings()).toBe(true);
		await openNotificationSettings();
		expect(invocations).toEqual([
			{ command: 'plugin:opener|open_url', args: { url: macNotificationSettingsURL, with: undefined } }
		]);
	});

	test('a desktop app without such a page cannot open one', async () => {
		const invocations: Invocation[] = [];
		insideTheApp('windows', invocations);
		expect(canOpenNotificationSettings()).toBe(false);
		await expect(openNotificationSettings()).rejects.toThrow('windows');
		expect(invocations).toEqual([]);
	});

	test('a browser cannot open them', async () => {
		inTheBrowser();
		expect(canOpenNotificationSettings()).toBe(false);
		await expect(openNotificationSettings()).rejects.toThrow('web');
	});
});
