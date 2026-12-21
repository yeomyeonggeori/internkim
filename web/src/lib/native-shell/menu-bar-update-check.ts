import type { AppUpdateCheckOutcome, AppUpdateOutcome, AvailableAppUpdate } from './app-update';

export const menuBarUpdateCheckRequestedEvent = 'menu-bar://update-check-requested';

export const menuBarUpdateCheckEvent = 'menu-bar://update-check';

export const menuBarUpdateInstallRequestedEvent = 'menu-bar://update-install-requested';

export const menuBarUpdateInstallEvent = 'menu-bar://update-install';

export type MenuBarUpdateCheckOutcome = AppUpdateCheckOutcome | 'ready';

export type MenuBarUpdateCheck = { outcome: MenuBarUpdateCheckOutcome; version: string | null };

export type MenuBarUpdateInstall = { outcome: 'installed' | 'failed'; version: string | null };

export type MenuBarUpdateCheckEvents = {
	listen: (event: string, handler: () => void) => Promise<() => void>;
	emit: (event: string, answer: MenuBarUpdateCheck | MenuBarUpdateInstall) => Promise<void>;
};

export type MenuBarUpdateChecker = {
	check: () => Promise<AppUpdateCheckOutcome>;
	install: () => Promise<AppUpdateOutcome>;
	available: () => AvailableAppUpdate | null;
	postponedVersion: () => string | null;
	holdUntilRelaunch: (version: string) => void;
};

export function menuBarUpdateCheckOf(outcome: AppUpdateCheckOutcome, available: AvailableAppUpdate | null, postponedVersion: string | null): MenuBarUpdateCheck {
	if (outcome === 'available' && available && available.version === postponedVersion) return { outcome: 'ready', version: available.version };
	const namesVersion = outcome === 'available' || outcome === 'installing';
	return { outcome, version: namesVersion ? (available?.version ?? null) : null };
}

export async function answerMenuBarUpdateChecks(events: MenuBarUpdateCheckEvents, checker: MenuBarUpdateChecker): Promise<() => void> {
	const stopChecking = await events.listen(menuBarUpdateCheckRequestedEvent, () => {
		checker
			.check()
			.then((outcome) => events.emit(menuBarUpdateCheckEvent, menuBarUpdateCheckOf(outcome, checker.available(), checker.postponedVersion())))
			.catch((failure: unknown) => console.warn('the menu bar was not told whether a newer app exists', failure));
	});
	const stopInstalling = await events.listen(menuBarUpdateInstallRequestedEvent, () => {
		installFor(checker)
			.then((answer) => events.emit(menuBarUpdateInstallEvent, answer))
			.catch((failure: unknown) => console.warn('the menu bar was not told how the app update went', failure));
	});
	return () => {
		stopChecking();
		stopInstalling();
	};
}

async function installFor(checker: MenuBarUpdateChecker): Promise<MenuBarUpdateInstall> {
	const outcome = await checker.install();
	const version = checker.available()?.version ?? null;
	if (outcome !== 'installed' || !version) return { outcome: 'failed', version };
	checker.holdUntilRelaunch(version);
	return { outcome: 'installed', version };
}
