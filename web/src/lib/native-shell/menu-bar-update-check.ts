import type { AppUpdateCheckOutcome, AvailableAppUpdate } from './app-update';

export const menuBarUpdateCheckRequestedEvent = 'menu-bar://update-check-requested';

export const menuBarUpdateCheckEvent = 'menu-bar://update-check';

export type MenuBarUpdateCheck = { outcome: AppUpdateCheckOutcome; version: string | null };

export type MenuBarUpdateCheckEvents = {
	listen: (event: string, handler: () => void) => Promise<() => void>;
	emit: (event: string, answer: MenuBarUpdateCheck) => Promise<void>;
};

export type MenuBarUpdateChecker = {
	check: () => Promise<AppUpdateCheckOutcome>;
	available: () => AvailableAppUpdate | null;
};

export function menuBarUpdateCheckOf(outcome: AppUpdateCheckOutcome, available: AvailableAppUpdate | null): MenuBarUpdateCheck {
	const namesVersion = outcome === 'available' || outcome === 'installing';
	return { outcome, version: namesVersion ? (available?.version ?? null) : null };
}

export function answerMenuBarUpdateChecks(events: MenuBarUpdateCheckEvents, checker: MenuBarUpdateChecker): Promise<() => void> {
	return events.listen(menuBarUpdateCheckRequestedEvent, () => {
		checker
			.check()
			.then((outcome) => events.emit(menuBarUpdateCheckEvent, menuBarUpdateCheckOf(outcome, checker.available())))
			.catch((failure: unknown) => console.warn('the menu bar was not told whether a newer app exists', failure));
	});
}
