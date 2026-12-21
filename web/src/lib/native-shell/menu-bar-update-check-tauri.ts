import { emit, listen } from '@tauri-apps/api/event';
import { appUpdatePlatform } from './app-update';
import { appUpdateReady } from './app-update-ready.svelte';
import { tauriAppUpdate } from './app-update-tauri';
import { appUpdate } from './app-update.svelte';
import { answerMenuBarUpdateChecks } from './menu-bar-update-check';
import { shellPlatform } from './shell';

export async function answerMenuBarUpdateChecksFromThisPage(): Promise<() => void> {
	if (shellPlatform() !== appUpdatePlatform) return () => {};
	return answerMenuBarUpdateChecks({ listen, emit }, {
		check: () => appUpdate.check(tauriAppUpdate),
		install: () => appUpdate.install(),
		available: () => appUpdate.state.available,
		postponedVersion: () => appUpdateReady.postponedVersion,
		holdUntilRelaunch: (version) => appUpdateReady.holdUntilRelaunch(version)
	});
}
