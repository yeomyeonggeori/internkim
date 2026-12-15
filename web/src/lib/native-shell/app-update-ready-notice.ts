import { toast } from 'svelte-sonner';

export type AppUpdateReadyText = {
	appUpdateReady: string;
	appUpdateReadyDetail: string;
	appUpdateRelaunch: string;
	appUpdateLater: string;
	appUpdateFailed: string;
};

export function announceAppUpdateReady(text: AppUpdateReadyText, relaunch: () => Promise<void>, id?: string | number): void {
	toast.success(text.appUpdateReady, {
		id,
		description: text.appUpdateReadyDetail,
		duration: Number.POSITIVE_INFINITY,
		action: { label: text.appUpdateRelaunch, onClick: () => relaunchAnnouncingFailure(text, relaunch) },
		cancel: { label: text.appUpdateLater, onClick: () => undefined }
	});
}

function relaunchAnnouncingFailure(text: AppUpdateReadyText, relaunch: () => Promise<void>): void {
	relaunch().catch((failure: unknown) => {
		console.warn('the updated app did not relaunch', { failure });
		toast.error(text.appUpdateFailed);
	});
}
