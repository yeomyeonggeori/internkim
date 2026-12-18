import { afterEach, describe, expect, jest, setSystemTime, test } from 'bun:test';
import {
	appUpdateCheckMilliseconds,
	appUpdateRecheckWhenShownMilliseconds,
	appUpdaterOf,
	type AppUpdateNotice,
	type AppUpdatePlugin,
	type AppUpdateState,
	type AppUpdater
} from '../../../src/lib/native-shell/app-update';

type Recorded = { checks: number; installs: number; relaunches: number };

function pluginOffering(version: string | null, recorded: Recorded, install: () => Promise<void> = async () => {}): () => Promise<AppUpdatePlugin> {
	return async () => ({
		check: async () => {
			recorded.checks += 1;
			if (version === null) return null;
			return {
				version,
				install: async () => {
					recorded.installs += 1;
					await install();
				}
			};
		},
		relaunch: async () => {
			recorded.relaunches += 1;
		}
	});
}

function freshUpdate(): { state: AppUpdateState; updater: AppUpdater } {
	const state: AppUpdateState = { available: null, isInstalling: false };
	return { state, updater: appUpdaterOf(state) };
}

function nothingRecorded(): Recorded {
	return { checks: 0, installs: 0, relaunches: 0 };
}

async function settled(): Promise<void> {
	await Promise.resolve();
	await Promise.resolve();
	await Promise.resolve();
}

afterEach(() => {
	jest.useRealTimers();
	setSystemTime();
});

describe('the Mac app updating itself', () => {
	test('asks nothing outside the Mac app', async () => {
		for (const platform of ['web', 'ios', 'android', 'windows', 'linux']) {
			const recorded = nothingRecorded();
			const { state, updater } = freshUpdate();
			updater.watch(platform, pluginOffering('1.2.0', recorded), new EventTarget())();
			await settled();
			expect(recorded.checks).toBe(0);
			expect(state.available).toBeNull();
		}
	});

	test('offers the newer version it is told about, and asks again every six hours', async () => {
		jest.useFakeTimers();
		const recorded = nothingRecorded();
		const { state, updater } = freshUpdate();
		const stop = updater.watch('macos', pluginOffering('1.2.0', recorded), new EventTarget());
		await settled();
		expect(state.available?.version).toBe('1.2.0');
		expect(recorded.checks).toBe(1);
		jest.advanceTimersByTime(appUpdateCheckMilliseconds);
		await settled();
		expect(recorded.checks).toBe(2);
		stop();
		jest.advanceTimersByTime(appUpdateCheckMilliseconds);
		await settled();
		expect(recorded.checks).toBe(2);
	});

	test('asks again when its window is shown, but not twice within a minute', async () => {
		const recorded = nothingRecorded();
		const window = new EventTarget();
		const startedAt = new Date('2026-12-14T09:00:00Z').getTime();
		setSystemTime(startedAt);
		const stop = freshUpdate().updater.watch('macos', pluginOffering('1.2.0', recorded), window);
		await settled();
		window.dispatchEvent(new Event('focus'));
		await settled();
		expect(recorded.checks).toBe(1);
		setSystemTime(startedAt + appUpdateRecheckWhenShownMilliseconds);
		window.dispatchEvent(new Event('focus'));
		await settled();
		expect(recorded.checks).toBe(2);
		stop();
		setSystemTime(startedAt + 3 * appUpdateRecheckWhenShownMilliseconds);
		window.dispatchEvent(new Event('focus'));
		await settled();
		expect(recorded.checks).toBe(2);
	});

	test('offers nothing when the app is the newest', async () => {
		const { state, updater } = freshUpdate();
		await updater.check(pluginOffering(null, nothingRecorded()));
		expect(state.available).toBeNull();
		expect(await updater.install()).toBe('nothing-to-install');
	});

	test('installs without relaunching, and shows it is installing meanwhile', async () => {
		const recorded = nothingRecorded();
		const { state, updater } = freshUpdate();
		let finishInstalling = () => {};
		const installing = new Promise<void>((resolve) => {
			finishInstalling = resolve;
		});
		await updater.check(pluginOffering('1.2.0', recorded, () => installing));
		const outcome = updater.install();
		await settled();
		expect(state.isInstalling).toBe(true);
		expect(await updater.install()).toBe('nothing-to-install');
		expect(recorded.relaunches).toBe(0);
		finishInstalling();
		expect(await outcome).toBe('installed');
		expect(recorded).toEqual({ checks: 2, installs: 1, relaunches: 0 });
	});

	test('relaunches only when the person asks after installing', async () => {
		const recorded = nothingRecorded();
		const { updater } = freshUpdate();
		await updater.check(pluginOffering('1.2.0', recorded));
		expect(await updater.install()).toBe('installed');
		expect(recorded.relaunches).toBe(0);
		await updater.relaunch();
		expect(recorded.relaunches).toBe(1);
	});

	test('refuses to relaunch before any check has loaded the updater', async () => {
		await expect(freshUpdate().updater.relaunch()).rejects.toThrow('before its updater has been loaded');
	});

	test('installs the newest version even when a newer one came out after the last check', async () => {
		const offered = ['1.2.0', '1.3.0'];
		const installed: string[] = [];
		const { state, updater } = freshUpdate();
		await updater.check(async () => ({
			check: async () => {
				const version = offered.shift() ?? '1.3.0';
				return { version, install: async () => void installed.push(version) };
			},
			relaunch: async () => {}
		}));
		expect(state.available?.version).toBe('1.2.0');
		expect(await updater.install()).toBe('installed');
		expect(installed).toEqual(['1.3.0']);
	});

	test('installs nothing when the update it offered is no longer there', async () => {
		const offered: (string | null)[] = ['1.2.0', null];
		const recorded = nothingRecorded();
		const { state, updater } = freshUpdate();
		await updater.check(async () => ({
			check: async () => {
				const version = offered.shift() ?? null;
				return version === null ? null : { version, install: async () => void (recorded.installs += 1) };
			},
			relaunch: async () => {}
		}));
		expect(await updater.install()).toBe('nothing-to-install');
		expect(state.available).toBeNull();
		expect(recorded.installs).toBe(0);
	});

	test('asks again and keeps offering the update when installing it fails', async () => {
		const recorded = nothingRecorded();
		const { state, updater } = freshUpdate();
		const warn = console.warn;
		console.warn = () => {};
		try {
			await updater.check(pluginOffering('1.2.0', recorded, async () => Promise.reject(new Error('the download stopped'))));
			expect(await updater.install()).toBe('failed');
		} finally {
			console.warn = warn;
		}
		expect(state.isInstalling).toBe(false);
		expect(state.available?.version).toBe('1.2.0');
		expect(recorded).toEqual({ checks: 3, installs: 1, relaunches: 0 });
	});

	test('keeps what it last knew when asking fails', async () => {
		const { state, updater } = freshUpdate();
		await updater.check(pluginOffering('1.2.0', nothingRecorded()));
		const warn = console.warn;
		console.warn = () => {};
		try {
			await updater.check(async () => Promise.reject(new Error('unused: the plugin is already loaded')));
			const failing = freshUpdate();
			await failing.updater.check(async () => Promise.reject(new Error('offline')));
			expect(failing.state.available).toBeNull();
		} finally {
			console.warn = warn;
		}
		expect(state.available?.version).toBe('1.2.0');
	});
});

type Notices = string[];

function noticesInto(notices: Notices): AppUpdateNotice {
	return {
		current: () => notices.push('current'),
		unreachable: () => notices.push('unreachable'),
		installing: (version) => notices.push(`installing ${version}`),
		alreadyInstalling: (version) => notices.push(`already installing ${version}`),
		installed: (version) => notices.push(`installed ${version}`),
		failed: () => notices.push('failed')
	};
}

async function quietly<Result>(run: () => Promise<Result>): Promise<Result> {
	const warn = console.warn;
	console.warn = () => {};
	try {
		return await run();
	} finally {
		console.warn = warn;
	}
}

describe('updating the Mac app when the person asks from its menu', () => {
	test('says the app is current when nothing newer exists', async () => {
		const notices: Notices = [];
		const recorded = nothingRecorded();
		await freshUpdate().updater.updateWhenAsked(pluginOffering(null, recorded), noticesInto(notices));
		expect(notices).toEqual(['current']);
		expect(recorded).toEqual({ checks: 1, installs: 0, relaunches: 0 });
	});

	test('installs a newer version and says it is ready, leaving the relaunch to the person', async () => {
		const notices: Notices = [];
		const recorded = nothingRecorded();
		await freshUpdate().updater.updateWhenAsked(pluginOffering('1.2.0', recorded), noticesInto(notices));
		expect(notices).toEqual(['installing 1.2.0', 'installed 1.2.0']);
		expect(recorded).toEqual({ checks: 1, installs: 1, relaunches: 0 });
	});

	test('says the check failed when the updater cannot be asked', async () => {
		const notices: Notices = [];
		await quietly(() =>
			freshUpdate().updater.updateWhenAsked(async () => ({
				check: async () => Promise.reject(new Error('offline')),
				relaunch: async () => {}
			}), noticesInto(notices))
		);
		expect(notices).toEqual(['unreachable']);
	});

	test('says the check failed when the updater cannot be reached at all', async () => {
		const notices: Notices = [];
		await quietly(() =>
			freshUpdate().updater.updateWhenAsked(async () => Promise.reject(new Error('no updater')), noticesInto(notices))
		);
		expect(notices).toEqual(['unreachable']);
	});

	test('says the update failed when installing it fails', async () => {
		const notices: Notices = [];
		const failing = pluginOffering('1.2.0', nothingRecorded(), async () => Promise.reject(new Error('the download stopped')));
		await quietly(() => freshUpdate().updater.updateWhenAsked(failing, noticesInto(notices)));
		expect(notices).toEqual(['installing 1.2.0', 'failed']);
	});

	test('says it is already installing when asked again meanwhile, and installs once', async () => {
		const notices: Notices = [];
		const recorded = nothingRecorded();
		let finishInstalling = () => {};
		const installing = new Promise<void>((resolve) => {
			finishInstalling = resolve;
		});
		const { updater } = freshUpdate();
		const plugin = pluginOffering('1.2.0', recorded, () => installing);
		const first = updater.updateWhenAsked(plugin, noticesInto(notices));
		await settled();
		await updater.updateWhenAsked(plugin, noticesInto(notices));
		finishInstalling();
		await first;
		expect(notices).toEqual(['installing 1.2.0', 'already installing 1.2.0', 'installed 1.2.0']);
		expect(recorded).toEqual({ checks: 1, installs: 1, relaunches: 0 });
	});

	test('shows the sidebar item for the version a menu check found', async () => {
		const { state, updater } = freshUpdate();
		await quietly(() =>
			updater.updateWhenAsked(pluginOffering('1.2.0', nothingRecorded(), async () => Promise.reject(new Error('stopped'))), noticesInto([]))
		);
		expect(state.available?.version).toBe('1.2.0');
	});
});
