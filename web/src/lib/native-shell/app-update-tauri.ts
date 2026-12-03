import { hasNativeAppUpdater, type AppUpdatePlugin } from './app-update';

export async function tauriAppUpdate(): Promise<AppUpdatePlugin> {
	if (!hasNativeAppUpdater()) {
		throw new Error('the native app updater plugin is not enabled in this build');
	}
	const { check } = await import('@tauri-apps/plugin-updater');
	const { relaunch } = await import('@tauri-apps/plugin-process');
	return {
		check: async () => {
			const update = await check();
			if (!update) return null;
			return { version: update.version, install: () => update.downloadAndInstall() };
		},
		relaunch
	};
}
