import type { AppUpdateCheckOutcome, AvailableAppUpdate } from './app-update';

export const menuBarUpdateCheckRequestedEvent = 'menu-bar://update-check-requested';

export const menuBarUpdateCheckEvent = 'menu-bar://update-check';

export type MenuBarUpdateCheckOutcome = AppUpdateCheckOutcome | 'ready';

export type MenuBarUpdateCheck = { outcome: MenuBarUpdateCheckOutcome; version: string | null };

export type MenuBarUpdateCheckEvents = {
	listen: (event: string, handler: () => void) => Promise<() => void>;
	emit: (event: string, answer: MenuBarUpdateCheck) => Promise<void>;
};

export type MenuBarUpdateChecker = {
	check: () => Promise<AppUpdateCheckOutcome>;
	available: () => AvailableAppUpdate | null;
	postponedVersion: () => string | null;
	announceReady: (version: string) => void;
};

export function menuBarUpdateCheckOf(outcome: AppUpdateCheckOutcome, available: AvailableAppUpdate | null, postponedVersion: string | null): MenuBarUpdateCheck {
	if (outcome === 'available' && available && available.version === postponedVersion) return { outcome: 'ready', version: available.version };
	const namesVersion = outcome === 'available' || outcome === 'installing';
	return { outcome, version: namesVersion ? (available?.version ?? null) : null };
}

export function answerMenuBarUpdateChecks(events: MenuBarUpdateCheckEvents, checker: MenuBarUpdateChecker): Promise<() => void> {
	return events.listen(menuBarUpdateCheckRequestedEvent, () => {
		checker
			.check()
			.then((outcome) => events.emit(menuBarUpdateCheckEvent, answerFollowedThrough(checker, outcome)))
			.catch((failure: unknown) => console.warn('the menu bar was not told whether a newer app exists', failure));
	});
}

function answerFollowedThrough(checker: MenuBarUpdateChecker, outcome: AppUpdateCheckOutcome): MenuBarUpdateCheck {
	const answer = menuBarUpdateCheckOf(outcome, checker.available(), checker.postponedVersion());
	if (answer.outcome === 'ready' && answer.version) checker.announceReady(answer.version);
	return answer;
}
