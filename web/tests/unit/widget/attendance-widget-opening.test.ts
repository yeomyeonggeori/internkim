import { afterEach, describe, expect, test } from 'bun:test';
import { goWhereWidgetTapsPoint } from '$lib/widget/attendance-widget-opening';

type TestedApp = { commands: string[]; tap(path: string): Promise<void> };

const originalWindow = globalThis.window;
const originalIsTauri = Reflect.get(globalThis, 'isTauri');

function insideTauri(platform: string): TestedApp {
	const callbacks: ((message: unknown) => void)[] = [];
	const commands: string[] = [];
	let untaken: string | null = null;
	let tapped = 0;
	const tauriWindow = {
		__TAURI_INTERNALS__: {
			transformCallback: (callback: (message: unknown) => void) => callbacks.push(callback) - 1,
			unregisterCallback: () => {},
			invoke: async (command: string) => {
				commands.push(command);
				if (command !== 'plugin:attendance-widget|take_opened_page') return null;
				const taken = untaken;
				untaken = null;
				return taken;
			}
		},
		__TAURI_OS_PLUGIN_INTERNALS__: { platform }
	};
	Object.defineProperty(globalThis, 'window', { value: tauriWindow, configurable: true });
	Reflect.set(globalThis, 'isTauri', true);
	return {
		commands,
		tap: async (path) => {
			untaken = path;
			for (const callback of callbacks) callback({ message: null, index: tapped });
			tapped += 1;
			await Bun.sleep(0);
		}
	};
}

afterEach(() => {
	Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
	Reflect.set(globalThis, 'isTauri', originalIsTauri);
});

describe('tapping the attendance widget while the app is open', () => {
	for (const platform of ['ios', 'android']) {
		test(`goes to the page the widget names on ${platform}`, async () => {
			const app = insideTauri(platform);
			const visited: string[] = [];
			const stop = await goWhereWidgetTapsPoint((path) => visited.push(path));
			await app.tap('/attendance/');
			await app.tap('https://example.com/');
			stop();
			await app.tap('/attendance/');
			expect(app.commands[0]).toBe('plugin:attendance-widget|follow_opened_page');
			expect(visited).toEqual(['/attendance/']);
		});
	}

	test('asks nothing of a desktop app, which has no widget', async () => {
		const app = insideTauri('macos');
		await goWhereWidgetTapsPoint(() => {});
		expect(app.commands).toEqual([]);
	});
});
