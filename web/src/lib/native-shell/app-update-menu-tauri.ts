import { emit, listen } from '@tauri-apps/api/event';
import { toast } from 'svelte-sonner';
import { appUpdatePlatform, type AppUpdateNotice } from './app-update';
import { answerAppMenuUpdateChecks } from './app-update-menu';
import { announceAppUpdateReady, type AppUpdateReadyText } from './app-update-ready-notice';
import { tauriAppUpdate } from './app-update-tauri';
import { appUpdate } from './app-update.svelte';
import { shellPlatform } from './shell';

export type AppUpdateMenuText = AppUpdateReadyText & {
	appUpdateChecking: string;
	appUpdateCurrent: string;
	appUpdateUnreachable: string;
	appUpdating: string;
};

export async function answerAppMenuWithToasts(text: AppUpdateMenuText): Promise<() => void> {
	if (shellPlatform() !== appUpdatePlatform) return () => {};
	return answerAppMenuUpdateChecks({ emit, listen }, () => appUpdate.updateWhenAsked(tauriAppUpdate, toastsFollowingTheCheck(text)));
}

function toastsFollowingTheCheck(text: AppUpdateMenuText): AppUpdateNotice {
	const id = toast.loading(text.appUpdateChecking);
	return {
		current: () => toast.success(text.appUpdateCurrent, { id }),
		unreachable: () => toast.error(text.appUpdateUnreachable, { id }),
		installing: (version) => toast.loading(`${text.appUpdating} ${version}`, { id }),
		alreadyInstalling: (version) => toast.message(`${text.appUpdating} ${version}`, { id }),
		installed: () => announceAppUpdateReady(text, appUpdate.relaunch, id),
		failed: () => toast.error(text.appUpdateFailed, { id })
	};
}
