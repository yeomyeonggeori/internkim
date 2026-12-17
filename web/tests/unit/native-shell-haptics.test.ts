import { afterEach, describe, expect, test } from 'bun:test';
import { feelHaptic } from '$lib/native-shell/haptics';

type Invocation = { command: string; args: unknown };

const originalWindow = globalThis.window;
const originalIsTauri = Reflect.get(globalThis, 'isTauri');
const originalNavigator = globalThis.navigator;

function vibratingBrowser(patterns: unknown[]): void {
	const vibrate = (pattern: unknown) => {
		patterns.push(pattern);
		return true;
	};
	Object.defineProperty(globalThis, 'navigator', { value: { vibrate }, configurable: true, writable: true });
}

function insideTauri(platform: string, invocations: Invocation[]): void {
	Object.defineProperty(globalThis, 'window', {
		value: {
			__TAURI_INTERNALS__: {
				invoke: async (command: string, args: unknown) => {
					invocations.push({ command, args });
				}
			},
			__TAURI_OS_PLUGIN_INTERNALS__: { platform }
		},
		configurable: true,
		writable: true
	});
	Reflect.set(globalThis, 'isTauri', true);
}

async function invocationsSettle(invocations: Invocation[], expected: number): Promise<void> {
	for (let waited = 0; invocations.length < expected && waited < 1000; waited += 10) {
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}

afterEach(() => {
	Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
	Reflect.set(globalThis, 'isTauri', originalIsTauri);
	Object.defineProperty(globalThis, 'navigator', { value: originalNavigator, configurable: true, writable: true });
});

describe('feelHaptic inside the Tauri app', () => {
	test('plays each kind through the haptics plugin on a phone', async () => {
		const invocations: Invocation[] = [];
		const patterns: unknown[] = [];
		insideTauri('ios', invocations);
		vibratingBrowser(patterns);
		feelHaptic('selection');
		feelHaptic('touch');
		feelHaptic('success');
		feelHaptic('failure');
		await invocationsSettle(invocations, 4);
		expect(invocations.map((invocation) => invocation.command).sort()).toEqual(
			[
				'plugin:haptics|selection_feedback',
				'plugin:haptics|impact_feedback',
				'plugin:haptics|notification_feedback',
				'plugin:haptics|notification_feedback'
			].sort()
		);
		expect(invocations.map((invocation) => invocation.args)).toContainEqual({ style: 'light' });
		expect(invocations.map((invocation) => invocation.args)).toContainEqual({ type: 'success' });
		expect(invocations.map((invocation) => invocation.args)).toContainEqual({ type: 'error' });
		expect(patterns).toEqual([]);
	});

	test('stays still on a desktop window', async () => {
		const invocations: Invocation[] = [];
		insideTauri('macos', invocations);
		feelHaptic('touch');
		await invocationsSettle(invocations, 1);
		expect(invocations).toEqual([]);
	});
});

describe('feelHaptic in a browser', () => {
	test('vibrates once for each kind, and each kind feels different', () => {
		const patterns: unknown[] = [];
		vibratingBrowser(patterns);
		feelHaptic('selection');
		feelHaptic('touch');
		feelHaptic('success');
		feelHaptic('failure');
		expect(patterns).toHaveLength(4);
		expect(new Set(patterns.map((pattern) => JSON.stringify(pattern))).size).toBe(4);
	});

	test('stays still where the browser cannot vibrate', () => {
		Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true });
		expect(() => feelHaptic('touch')).not.toThrow();
	});
});
