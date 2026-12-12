import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { appUpdatePlatform } from '$lib/native-shell/app-update';

const tauriDirectory = new URL('../../../../.dependency/internkim-app/src-tauri/', import.meta.url);

type Capability = { platforms: string[]; windows: string[]; remote: { urls: string[] }; permissions: string[] };
type AppWindow = { label: string; url: string };

function jsonOf(path: string): unknown {
	return JSON.parse(readFileSync(new URL(path, tauriDirectory), 'utf8'));
}

function isCapability(value: unknown): value is Capability {
	return typeof value === 'object' && value !== null && 'platforms' in value && 'remote' in value && 'permissions' in value;
}

function windowsOf(configuration: unknown): AppWindow[] {
	if (typeof configuration !== 'object' || configuration === null || !('app' in configuration)) return [];
	const { app } = configuration;
	if (typeof app !== 'object' || app === null || !('windows' in app) || !Array.isArray(app.windows)) return [];
	return app.windows;
}

function urlPatternMatches(pattern: string, url: string): boolean {
	const expression = pattern.split('*').map((part) => part.replace(/[.?+^$()[\]{}|\\/]/g, '\\$&')).join('.*');
	return new RegExp(`^${expression}$`).test(url);
}

describe('the Mac app lets the page it loads update the app', () => {
	const capability = jsonOf('capabilities/app-update.json');
	if (!isCapability(capability)) throw new Error('capabilities/app-update.json is not a capability');
	const mainWindow = windowsOf(jsonOf('tauri.conf.json')).find((window) => window.label === 'main');

	test('on the platform the page asks the updater on', () => {
		expect(capability.platforms.map((platform) => platform.toLowerCase())).toContain(appUpdatePlatform);
	});

	test('with the updater and the relaunch the page calls', () => {
		expect(capability.permissions).toEqual(expect.arrayContaining(['updater:default', 'process:allow-restart']));
	});

	test('from the address its main window opens, and from a company path on it', () => {
		expect(mainWindow).toBeDefined();
		expect(capability.windows).toContain('main');
		const opened = new URL(mainWindow?.url ?? '');
		const companyPath = new URL(`/sample-company${opened.pathname}`, opened);
		for (const url of [opened, companyPath]) {
			expect(capability.remote.urls.some((pattern) => urlPatternMatches(pattern, url.href))).toBe(true);
		}
	});
});
