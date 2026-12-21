import { catchTheLockScreenUp } from '$lib/attendance/lock-screen-catch-up';
import { tellWhenTheWidgetCannotFollow } from '$lib/attendance/background-refresh-notice';
import { keepBackGestureOffOnMainPages } from '$lib/components/main-page-back-gesture.svelte';
import type { Locale } from '$lib/i18n/locale';
import { goWhereNativeNotificationsPoint, keepNativeDeviceClaimed } from '$lib/notifications/native-device';
import { keepActivityTokensClaimed } from '$lib/widget/attendance-activity-tokens';
import { goWhereWidgetTapsPoint } from '$lib/widget/attendance-widget-opening';
import { keepWidgetSupplied } from '$lib/widget/attendance-widget-supply';
import { tellWhenTheAppWasUpdatedWithToast, type AppUpdateDoneText } from './app-update-done-tauri';
import { answerAppMenuWithToasts, type AppUpdateMenuText } from './app-update-menu-tauri';
import { askToUseThisComputerOnce, keepDesktopControlled } from './desktop-control';
import { answerMenuBarFromThisPage } from './menu-bar-tauri';
import { feedMenuBarListsFromThisPage } from './menu-bar-lists-tauri';
import { answerMenuBarUpdateChecksFromThisPage } from './menu-bar-update-check-tauri';
import type { MenuBarListsPlace } from '$lib/menu-bar/menu-bar-lists-sync.svelte';
import { openLinksLeavingTheAppInBrowser } from './external-links';
import { keepShellStatusBarOnPageTheme } from './page-theme';
import { keepReadConversationsCleared } from './read-notifications';

export function bootNativeShellOnMount(onOpenedPath: (path: string) => void, appUpdateText: AppUpdateMenuText & AppUpdateDoneText): () => void {
	let stopped = false;
	const stopExternalLinks = openLinksLeavingTheAppInBrowser();
	const stopBackGesture = keepBackGestureOffOnMainPages();

	let stopFollowingPageTheme = () => {};
	keepShellStatusBarOnPageTheme().then(
		(stop) => {
			if (stopped) stop();
			else stopFollowingPageTheme = stop;
		},
		(failure: unknown) => console.warn('the shell status bar is not following the page theme', failure)
	);

	let stopFollowingNativeNotifications = () => {};
	goWhereNativeNotificationsPoint(onOpenedPath).then(
		(stop) => {
			if (stopped) stop();
			else stopFollowingNativeNotifications = stop;
		},
		(failure: unknown) => console.warn('the shell is not following notification taps', failure)
	);

	let stopFollowingWidgetTaps = () => {};
	goWhereWidgetTapsPoint(onOpenedPath).then(
		(stop) => {
			if (stopped) stop();
			else stopFollowingWidgetTaps = stop;
		},
		(failure: unknown) => console.warn('the shell is not following widget taps', failure)
	);

	keepNativeDeviceClaimed().catch((failure: unknown) =>
		console.warn('this device is not claimed for push', failure)
	);

	let stopClearingReadConversations = () => {};
	keepReadConversationsCleared().then(
		(stop) => {
			if (stopped) stop();
			else stopClearingReadConversations = stop;
		},
		(failure: unknown) => console.warn('the shell is not clearing conversations read elsewhere', failure)
	);

	let stopAnsweringAppMenu = () => {};
	answerAppMenuWithToasts(appUpdateText).then(
		(stop) => {
			if (stopped) stop();
			else stopAnsweringAppMenu = stop;
		},
		(failure: unknown) => console.warn('the app menu cannot check for updates through this page', failure)
	);

	tellWhenTheAppWasUpdatedWithToast(appUpdateText).catch((failure: unknown) =>
		console.warn('the app could not tell whether it was updated', failure)
	);

	let stopAnsweringMenuBar = () => {};
	answerMenuBarFromThisPage().then(
		(stop) => {
			if (stopped) stop();
			else stopAnsweringMenuBar = stop;
		},
		(failure: unknown) => console.warn('the menu bar cannot reach this page', failure)
	);

	let stopAnsweringMenuBarUpdateChecks = () => {};
	answerMenuBarUpdateChecksFromThisPage().then(
		(stop) => {
			if (stopped) stop();
			else stopAnsweringMenuBarUpdateChecks = stop;
		},
		(failure: unknown) => console.warn('the menu bar cannot check for updates through this page', failure)
	);

	return () => {
		stopped = true;
		stopAnsweringMenuBarUpdateChecks();
		stopAnsweringMenuBar();
		stopAnsweringAppMenu();
		stopClearingReadConversations();
		stopFollowingPageTheme();
		stopFollowingWidgetTaps();
		stopFollowingNativeNotifications();
		stopBackGesture();
		stopExternalLinks();
	};
}

export function startNativeDesktopControl(): () => void {
	return keepDesktopControlled();
}

export function startMenuBarLists(place: MenuBarListsPlace | null): () => void {
	return feedMenuBarListsFromThisPage(place);
}

export function syncNativeAttendanceWidgets(): void {
	keepWidgetSupplied().catch((failure: unknown) =>
		console.warn('the widget holds no key of its own', failure)
	);
	keepActivityTokensClaimed().catch((failure: unknown) =>
		console.warn('the lock screen is not following attendance', failure)
	);
	catchTheLockScreenUp();
	tellWhenTheWidgetCannotFollow();
}

export function askNativeDesktopPermission(locale: Locale): Promise<unknown> {
	return askToUseThisComputerOnce(locale);
}
