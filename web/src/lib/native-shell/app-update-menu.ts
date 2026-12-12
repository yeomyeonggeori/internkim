export const appUpdateCheckRequestedEvent = 'app-update://check-requested';

export const appUpdateCheckHeardEvent = 'app-update://check-heard';

export type AppMenuEvents = {
	listen: (event: string, handler: () => void) => Promise<() => void>;
	emit: (event: string) => Promise<void>;
};

export function answerAppMenuUpdateChecks(events: AppMenuEvents, answer: () => Promise<void>): Promise<() => void> {
	return events.listen(appUpdateCheckRequestedEvent, () => {
		events.emit(appUpdateCheckHeardEvent).catch((failure: unknown) =>
			console.warn('the app was not told its update check was heard', failure)
		);
		answer().catch((failure: unknown) => console.warn('the update check the app menu asked for did not finish', failure));
	});
}
