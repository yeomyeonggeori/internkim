import { describe, expect, test } from 'bun:test';
import type { AppUpdateOutcome, AvailableAppUpdate } from '../../../src/lib/native-shell/app-update';
import {
	answerMenuBarUpdateChecks,
	menuBarUpdateCheckEvent,
	menuBarUpdateCheckOf,
	menuBarUpdateCheckRequestedEvent,
	menuBarUpdateInstallEvent,
	menuBarUpdateInstallRequestedEvent,
	type MenuBarUpdateCheck,
	type MenuBarUpdateCheckEvents,
	type MenuBarUpdateChecker,
	type MenuBarUpdateInstall
} from '../../../src/lib/native-shell/menu-bar-update-check';

type Emitted = { event: string; answer: MenuBarUpdateCheck | MenuBarUpdateInstall };

type FakeShell = { events: MenuBarUpdateCheckEvents; ask: () => void; askToInstall: () => void; emitted: Emitted[]; listening: () => boolean };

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
		askToInstall: () => handlers.get(menuBarUpdateInstallRequestedEvent)?.(),
		emitted,
		listening: () => handlers.has(menuBarUpdateCheckRequestedEvent) || handlers.has(menuBarUpdateInstallRequestedEvent)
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

function checkerFinding(version: string | null, overrides: Partial<MenuBarUpdateChecker> = {}): MenuBarUpdateChecker {
	return {
		check: async () => (version ? 'available' : 'current'),
		install: async (): Promise<AppUpdateOutcome> => 'installed',
		available: () => (version ? updateTo(version) : null),
		postponedVersion: () => null,
		holdUntilRelaunch: () => {},
		...overrides
	};
}

describe('the page answering the Mac menu bar update check', () => {
	test('checks without installing and tells the menu bar what it found', async () => {
		const shell = fakeShell();
		let installs = 0;
		await answerMenuBarUpdateChecks(shell.events, checkerFinding('1.2.0', {
			install: async () => {
				installs += 1;
				return 'installed';
			}
		}));
		shell.ask();
		await settled();
		expect(installs).toBe(0);
		expect(shell.emitted).toEqual([{ event: menuBarUpdateCheckEvent, answer: { outcome: 'available', version: '1.2.0' } }]);
	});

	test('calls the version installed and restarted later ready, without opening a question of its own', async () => {
		const shell = fakeShell();
		await answerMenuBarUpdateChecks(shell.events, checkerFinding('1.2.0', { postponedVersion: () => '1.2.0' }));
		shell.ask();
		await settled();
		expect(shell.emitted).toEqual([{ event: menuBarUpdateCheckEvent, answer: { outcome: 'ready', version: '1.2.0' } }]);
	});

	test('installs only when the menu bar asks, then holds the version until the app restarts', async () => {
		const shell = fakeShell();
		const held: string[] = [];
		await answerMenuBarUpdateChecks(shell.events, checkerFinding('1.2.0', { holdUntilRelaunch: (version) => held.push(version) }));
		shell.askToInstall();
		await settled();
		expect(held).toEqual(['1.2.0']);
		expect(shell.emitted).toEqual([{ event: menuBarUpdateInstallEvent, answer: { outcome: 'installed', version: '1.2.0' } }]);
	});

	test('says the install failed, and holds nothing, when nothing was installed', async () => {
		for (const outcome of ['failed', 'nothing-to-install'] as const) {
			const shell = fakeShell();
			const held: string[] = [];
			await answerMenuBarUpdateChecks(shell.events, checkerFinding('1.2.0', { install: async () => outcome, holdUntilRelaunch: (version) => held.push(version) }));
			shell.askToInstall();
			await settled();
			expect(held).toEqual([]);
			expect(shell.emitted).toEqual([{ event: menuBarUpdateInstallEvent, answer: { outcome: 'failed', version: '1.2.0' } }]);
		}
	});

	test('stops answering once the page lets go', async () => {
		const shell = fakeShell();
		const stop = await answerMenuBarUpdateChecks(shell.events, checkerFinding(null));
		expect(shell.listening()).toBe(true);
		stop();
		expect(shell.listening()).toBe(false);
	});
});
