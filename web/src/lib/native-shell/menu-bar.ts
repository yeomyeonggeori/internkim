import { z } from 'zod';
import type { AttendanceKind } from '../../routes/attendance/attendance-context.svelte';
import { secondsWorkedSinceFirstShiftBegan, type DayEvents } from '../../routes/attendance/shared/attendance-day-events';

export const menuBarStateRequestedEvent = 'menu-bar://state-requested';

export const menuBarStateEvent = 'menu-bar://state';

export const menuBarClockEvent = 'menu-bar://clock';

export const menuBarClockFailedEvent = 'menu-bar://clock-failed';

export type MenuBarLocation = { id: string; name: string };

export type MenuBarAttendance = {
	nextKind: AttendanceKind;
	locations: MenuBarLocation[];
	asksFirst: boolean;
	workedSeconds: number;
	currentLocationID: string | null;
};

export type MenuBarState = {
	hostVersion: string | null;
	attendance: MenuBarAttendance | null;
};

const clockRequestSchema = z.strictObject({
	kind: z.enum(['clock_in', 'clock_out']),
	locationID: z.string()
});

export type MenuBarClock = z.infer<typeof clockRequestSchema>;

export type MenuBarClockFailed = {
	message: string;
};

export type MenuBarEvents = {
	listen: (event: string, handler: (payload: unknown) => void) => Promise<() => void>;
	emit: (event: string, payload: MenuBarState | MenuBarClockFailed) => Promise<void>;
};

export type MenuBarPage = {
	readState: () => Promise<MenuBarState>;
	currentState?: () => MenuBarState;
	onStateChange?: (notify: () => void) => () => void;
	clock: (request: MenuBarClock) => Promise<void>;
};

export type TodayForMenuBar = {
	summary: unknown;
	isShowingStored: boolean;
	nextKind: AttendanceKind;
	locations: MenuBarLocation[];
	clockInNobodyClosed: unknown;
	activeLeave?: unknown;
	day: DayEvents;
	currentLocationID: string;
};

export function menuBarAttendanceOf(today: TodayForMenuBar, now: Date): MenuBarAttendance | null {
	if (!today.summary || today.isShowingStored) return null;
	return {
		nextKind: today.nextKind,
		locations: today.locations.map(({ id, name }) => ({ id, name })),
		asksFirst: today.nextKind === 'clock_in' && Boolean(today.clockInNobodyClosed || today.activeLeave),
		workedSeconds: secondsWorkedSinceFirstShiftBegan(today.day, now),
		currentLocationID: today.nextKind === 'clock_out' && today.currentLocationID ? today.currentLocationID : null
	};
}

export async function answerMenuBar(events: MenuBarEvents, page: MenuBarPage): Promise<() => void> {
	const sendState = () => sendMenuBarState(events, page);
	const pushCurrentState = () => {
		if (!page.currentState) return sendState();
		void events
			.emit(menuBarStateEvent, page.currentState())
			.catch((failure: unknown) => console.warn('the menu bar was not told what the page knows', failure));
	};
	const stopAnsweringState = await events.listen(menuBarStateRequestedEvent, sendState);
	const stopFollowingChanges = page.onStateChange?.(pushCurrentState) ?? (() => {});
	const stopClocking = await events.listen(menuBarClockEvent, (payload) => {
		const request = clockRequestSchema.safeParse(payload);
		if (!request.success) return console.warn('the menu bar asked for a clock the page cannot read', { payload });
		page
			.clock(request.data)
			.then(sendState)
			.catch((failure: unknown) => {
				console.warn('the clock the menu bar asked for was not recorded', failure);
				const message = failure instanceof Error ? failure.message : String(failure);
				void events
					.emit(menuBarClockFailedEvent, { message })
					.catch((emitFailure: unknown) => console.warn('the menu bar was not told the clock failed', emitFailure));
				sendState();
			});
	});
	return () => {
		stopFollowingChanges();
		stopAnsweringState();
		stopClocking();
	};
}

function sendMenuBarState(events: MenuBarEvents, page: MenuBarPage): void {
	page
		.readState()
		.then((state) => events.emit(menuBarStateEvent, state))
		.catch((failure: unknown) => console.warn('the menu bar was not told what the page knows', failure));
}
