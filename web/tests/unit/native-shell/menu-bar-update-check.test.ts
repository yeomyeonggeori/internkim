import { describe, expect, test } from 'bun:test';
import type { AvailableAppUpdate } from '../../../src/lib/native-shell/app-update';
import {
	answerMenuBarUpdateChecks,
	menuBarUpdateCheckEvent,
	menuBarUpdateCheckOf,
	menuBarUpdateCheckRequestedEvent,
	type MenuBarUpdateCheck,
	type MenuBarUpdateCheckEvents
} from '../../../src/lib/native-shell/menu-bar-update-check';

type Emitted = { event: string; answer: MenuBarUpdateCheck };

type FakeShell = { events: MenuBarUpdateCheckEvents; ask: () => void; emitted: Emitted[]; listening: () => boolean };

function fakeShell(): FakeShell {
	const handlers = new Map<string, () => void>();
	const emitted: Emitted[] = [];
	return {
		events: {
			listen: async (event, handler) => {
				handlers.set(event, handler);
				return () => handlers.delete(event);
			},
			emit: async (event, answer) => {
				emitted.push({ event, answer });
			}
		},
		ask: () => handlers.get(menuBarUpdateCheckRequestedEvent)?.(),
		emitted,
		listening: () => handlers.has(menuBarUpdateCheckRequestedEvent)
	};
}

function updateTo(version: string): AvailableAppUpdate {
	return { version, install: async () => {} };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the answer to an update check the menu bar asked for', () => {
	test('names the version only when one is available or being installed', () => {
		expect(menuBarUpdateCheckOf('available', updateTo('1.2.0'), null)).toEqual({ outcome: 'available', version: '1.2.0' });
		expect(menuBarUpdateCheckOf('installing', updateTo('1.2.0'), null)).toEqual({ outcome: 'installing', version: '1.2.0' });
		expect(menuBarUpdateCheckOf('installing', null, null)).toEqual({ outcome: 'installing', version: null });
		expect(menuBarUpdateCheckOf('current', null, null)).toEqual({ outcome: 'current', version: null });
		expect(menuBarUpdateCheckOf('unreachable', updateTo('1.2.0'), null)).toEqual({ outcome: 'unreachable', version: null });
	});

	test('calls the version a person answered later to ready, and a newer one still available', () => {
		expect(menuBarUpdateCheckOf('available', updateTo('1.2.0'), '1.2.0')).toEqual({ outcome: 'ready', version: '1.2.0' });
		expect(menuBarUpdateCheckOf('available', updateTo('1.3.0'), '1.2.0')).toEqual({ outcome: 'available', version: '1.3.0' });
		expect(menuBarUpdateCheckOf('installing', updateTo('1.2.0'), '1.2.0')).toEqual({ outcome: 'installing', version: '1.2.0' });
	});
});

describe('the page answering the Mac menu bar update check', () => {
	test('checks without installing and tells the menu bar what it found', async () => {
		const shell = fakeShell();
		let checks = 0;
		await answerMenuBarUpdateChecks(shell.events, {
			check: async () => {
				checks += 1;
				return 'available';
			},
			available: () => updateTo('1.2.0'),
			postponedVersion: () => null,
			announceReady: () => {
				throw new Error('a version nobody installed is not ready');
			}
		});
		shell.ask();
		await settled();
		expect(checks).toBe(1);
		expect(shell.emitted).toEqual([{ event: menuBarUpdateCheckEvent, answer: { outcome: 'available', version: '1.2.0' } }]);
	});

	test('shows the relaunch question again for the version installed and answered later', async () => {
		const shell = fakeShell();
		const announced: string[] = [];
		await answerMenuBarUpdateChecks(shell.events, {
			check: async () => 'available',
			available: () => updateTo('1.2.0'),
			postponedVersion: () => '1.2.0',
			announceReady: (version) => announced.push(version)
		});
		shell.ask();
		await settled();
		expect(announced).toEqual(['1.2.0']);
		expect(shell.emitted).toEqual([{ event: menuBarUpdateCheckEvent, answer: { outcome: 'ready', version: '1.2.0' } }]);
	});

	test('offers a version newer than the one answered later without asking about the older one', async () => {
		const shell = fakeShell();
		const announced: string[] = [];
		await answerMenuBarUpdateChecks(shell.events, {
			check: async () => 'available',
			available: () => updateTo('1.3.0'),
			postponedVersion: () => '1.2.0',
			announceReady: (version) => announced.push(version)
		});
		shell.ask();
		await settled();
		expect(announced).toEqual([]);
		expect(shell.emitted).toEqual([{ event: menuBarUpdateCheckEvent, answer: { outcome: 'available', version: '1.3.0' } }]);
	});

	test('stops answering once the page lets go', async () => {
		const shell = fakeShell();
		const stop = await answerMenuBarUpdateChecks(shell.events, { check: async () => 'current', available: () => null, postponedVersion: () => null, announceReady: () => {} });
		expect(shell.listening()).toBe(true);
		stop();
		expect(shell.listening()).toBe(false);
	});
});
