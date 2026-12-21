import { toast } from 'svelte-sonner';
import { lastAppVersionKey, tellWhenTheAppWasUpdated, type AppVersionMemory } from './app-update-done';
import { shellPlatform } from './shell';

export type AppUpdateDoneText = { appUpdateDone: string; appVersion: string };

export async function tellWhenTheAppWasUpdatedWithToast(text: AppUpdateDoneText): Promise<void> {
	await tellWhenTheAppWasUpdated(shellPlatform(), readRunningVersion, localStorageMemory(), (version) =>
		toast.success(text.appUpdateDone, { description: `${text.appVersion} ${version}` })
	);
}

async function readRunningVersion(): Promise<string> {
	const { getVersion } = await import('@tauri-apps/api/app');
	return getVersion();
}

function localStorageMemory(): AppVersionMemory {
	return {
		read: () => window.localStorage.getItem(lastAppVersionKey),
		write: (version) => window.localStorage.setItem(lastAppVersionKey, version)
	};
}
