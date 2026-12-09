import { afterEach, describe, expect, test } from 'bun:test';
import { followNativeSafeArea } from '$lib/native-shell/safe-area';

type SafeArea = { top: number; right: number; bottom: number; left: number };
type RawMessage = { index: number; message: SafeArea };

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;
const originalIsTauri = Reflect.get(globalThis, 'isTauri');

function insideTauri(platform: string, commands: string[], callbacks: ((raw: RawMessage) => void)[], current: SafeArea): void {
	Object.defineProperty(globalThis, 'window', {
		value: {
			__TAURI_INTERNALS__: {
				transformCallback: (callback: (raw: RawMessage) => void) => callbacks.push(callback) - 1,
				invoke: async (command: string) => {
					commands.push(command);
					return command === 'plugin:keyboard|system_insets' ? current : undefined;
				}
			},
			__TAURI_OS_PLUGIN_INTERNALS__: { platform }
		},
		configurable: true,
		writable: true
	});
	Reflect.set(globalThis, 'isTauri', true);
}

function pageRoot(properties: Map<string, string>): void {
	const style = {
		setProperty: (name: string, value: string) => properties.set(name, value),
		removeProperty: (name: string) => properties.delete(name)
	};
	Object.defineProperty(globalThis, 'document', { value: { documentElement: { style } }, configurable: true, writable: true });
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
	Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
	Object.defineProperty(globalThis, 'document', { value: originalDocument, configurable: true });
	Reflect.set(globalThis, 'isTauri', originalIsTauri);
});

describe('followNativeSafeArea inside the Tauri app', () => {
	test('gives the page the Android system bars it draws under, and follows them', async () => {
		const commands: string[] = [];
		const callbacks: ((raw: RawMessage) => void)[] = [];
		const properties = new Map<string, string>();
		insideTauri('android', commands, callbacks, { top: 24, right: 0, bottom: 48, left: 0 });
		pageRoot(properties);
		const stop = followNativeSafeArea();
		await settled();
		expect(commands).toEqual(['plugin:keyboard|register_listener', 'plugin:keyboard|system_insets']);
		expect(properties.get('--app-native-safe-top')).toBe('24px');
		expect(properties.get('--app-native-safe-bottom')).toBe('48px');
		callbacks.at(-1)?.({ index: 0, message: { top: 24, right: 0, bottom: 0, left: 0 } });
		expect(properties.get('--app-native-safe-bottom')).toBe('0px');
		stop();
		await settled();
		expect(properties.size).toBe(0);
	});

	test('leaves iOS to env(), which WebKit already fills with the safe area', async () => {
		const commands: string[] = [];
		const properties = new Map<string, string>();
		insideTauri('ios', commands, [], { top: 0, right: 0, bottom: 0, left: 0 });
		pageRoot(properties);
		followNativeSafeArea()();
		await settled();
		expect(commands).toEqual([]);
		expect(properties.size).toBe(0);
	});
});
