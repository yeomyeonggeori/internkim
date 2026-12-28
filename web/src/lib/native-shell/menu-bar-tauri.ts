import { emit, listen } from '@tauri-apps/api/event';
import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
import { readHostWhileItMayBeAway } from '$lib/host/host-update-client';
import { versionOfTag } from '$lib/host/host-version';
import { appUpdatePlatform } from './app-update';
import {
	answerMenuBar,
	menuBarAttendanceOf,
	type MenuBarAttendance,
	type MenuBarClock,
	type MenuBarState
} from './menu-bar';
import { shellPlatform } from './shell';

let lastHostVersion: string | null = null;

export async function answerMenuBarFromThisPage(): Promise<() => void> {
	if (shellPlatform() !== appUpdatePlatform) return () => {};
	return answerMenuBar(
		{
			listen: (event, handler) => listen<unknown>(event, (message) => handler(message.payload)),
			emit
		},
		{
			readState: readMenuBarState,
			currentState: currentMenuBarState,
			onStateChange: (notify) => myAttendanceToday.subscribeState(notify),
			clock: clockFromMenuBar
		}
	);
}

function currentMenuBarState(): MenuBarState {
	return {
		hostVersion: lastHostVersion,
		attendance: menuBarAttendanceOf(myAttendanceToday, new Date())
	};
}

async function readMenuBarState(): Promise<MenuBarState> {
	const [hostVersion, attendance] = await Promise.allSettled([readInstalledHostVersion(), readAttendance()]);
	return {
		hostVersion: settledOrNull(hostVersion, 'host version'),
		attendance: settledOrNull(attendance, 'attendance')
	};
}

function settledOrNull<Value>(result: PromiseSettledResult<Value | null>, what: string): Value | null {
	if (result.status === 'fulfilled') return result.value;
	console.warn(`the menu bar shows no ${what}`, result.reason);
	return null;
}

async function readInstalledHostVersion(): Promise<string | null> {
	const reading = await readHostWhileItMayBeAway();
	lastHostVersion = reading.isAnswered ? versionOfTag(reading.version.installedVersion) : null;
	return lastHostVersion;
}

async function readAttendance(): Promise<MenuBarAttendance | null> {
	await myAttendanceToday.load(true);
	return menuBarAttendanceOf(myAttendanceToday, new Date());
}

function clockFromMenuBar(request: MenuBarClock): Promise<void> {
	return myAttendanceToday.clock(request.kind, request.locationID);
}
