import { z } from 'zod';
import type { AttendanceKind } from '../../routes/attendance/attendance-context.svelte';
import { secondsWorkedSinceFirstShiftBegan, type DayEvents } from '../../routes/attendance/shared/attendance-day-events';
import { AskFailure, type AskFailureKind } from '$lib/voice/ask-the-agent';

export const menuBarStateRequestedEvent = 'menu-bar://state-requested';

export const menuBarStateEvent = 'menu-bar://state';

export const menuBarClockEvent = 'menu-bar://clock';

export const menuBarAskEvent = 'menu-bar://ask';

export const menuBarAskStateEvent = 'menu-bar://ask-state';

export const menuBarOpenAnswerEvent = 'menu-bar://open-answer';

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
	speechReadiness: number | null;
};

type MenuBarAnnouncement = MenuBarState & { takesAsks: true };

const askSchema = z.discriminatedUnion('kind', [
	z.strictObject({ kind: z.literal('text'), text: z.string().trim().min(1) }),
	z.strictObject({
		kind: z.literal('recording'),
		recording: z.strictObject({ contentBase64: z.string().min(1), contentType: z.literal('audio/wav') })
	})
]);

export type MenuBarAsk = z.infer<typeof askSchema>;

export type AnswerPlace = { messageID: string };

export type AskReport =
	| { phase: 'working'; question?: string }
	| { phase: 'answered'; answer: AnswerPlace }
	| { phase: 'failed'; failure: AskFailureKind };

const openAnswerSchema = z.strictObject({ messageID: z.string().min(1) });

const clockRequestSchema = z.strictObject({
	kind: z.enum(['clock_in', 'clock_out']),
	locationID: z.string()
});

export type MenuBarClock = z.infer<typeof clockRequestSchema>;

export type MenuBarEvents = {
	listen: (event: string, handler: (payload: unknown) => void) => Promise<() => void>;
	emit: (event: string, payload: MenuBarAnnouncement | AskReport) => Promise<void>;
};

export type MenuBarPage = {
	readState: () => Promise<MenuBarState>;
	clock: (request: MenuBarClock) => Promise<void>;
	ask: (asked: MenuBarAsk, heard: (question: string) => void) => Promise<AnswerPlace>;
	openAnswer: (answer: AnswerPlace) => Promise<void>;
};

export type TodayForMenuBar = {
	summary: unknown;
	isShowingStored: boolean;
	nextKind: AttendanceKind;
	locations: MenuBarLocation[];
	clockInNobodyClosed: unknown;
	day: DayEvents;
	currentLocationID: string;
};

export function menuBarAttendanceOf(today: TodayForMenuBar, now: Date): MenuBarAttendance | null {
	if (!today.summary || today.isShowingStored) return null;
	return {
		nextKind: today.nextKind,
		locations: today.locations.map(({ id, name }) => ({ id, name })),
		asksFirst: today.nextKind === 'clock_in' && Boolean(today.clockInNobodyClosed),
		workedSeconds: secondsWorkedSinceFirstShiftBegan(today.day, now),
		currentLocationID: today.nextKind === 'clock_out' && today.currentLocationID ? today.currentLocationID : null
	};
}

export async function answerMenuBar(events: MenuBarEvents, page: MenuBarPage): Promise<() => void> {
	const sendState = () => sendMenuBarState(events, page);
	const stopAnsweringState = await events.listen(menuBarStateRequestedEvent, sendState);
	const stopClocking = await events.listen(menuBarClockEvent, (payload) => {
		const request = clockRequestSchema.safeParse(payload);
		if (!request.success) return console.warn('the menu bar asked for a clock the page cannot read', { payload });
		page
			.clock(request.data)
			.then(sendState)
			.catch((failure: unknown) => console.warn('the clock the menu bar asked for was not recorded', failure));
	});
	const stopAsking = await events.listen(menuBarAskEvent, (payload) => {
		const asked = askSchema.safeParse(payload);
		if (!asked.success) return console.warn('the menu bar asked something the page cannot read', { payload });
		void askFromMenuBar(events, page, asked.data);
	});
	const stopOpening = await events.listen(menuBarOpenAnswerEvent, (payload) => {
		const answer = openAnswerSchema.safeParse(payload);
		if (!answer.success) return console.warn('the menu bar asked to open an answer the page cannot read', { payload });
		page.openAnswer(answer.data).catch((failure: unknown) => console.warn('the answer the menu bar asked for was not opened', failure));
	});
	return () => {
		stopAnsweringState();
		stopClocking();
		stopAsking();
		stopOpening();
	};
}

function sendMenuBarState(events: MenuBarEvents, page: MenuBarPage): void {
	page
		.readState()
		.then((state) => events.emit(menuBarStateEvent, { ...state, takesAsks: true }))
		.catch((failure: unknown) => console.warn('the menu bar was not told what the page knows', failure));
}

async function askFromMenuBar(events: MenuBarEvents, page: MenuBarPage, asked: MenuBarAsk): Promise<void> {
	await events.emit(menuBarAskStateEvent, { phase: 'working' });
	const reportHeard = (question: string) => void events.emit(menuBarAskStateEvent, { phase: 'working', question });
	const report = await page.ask(asked, reportHeard).then(
		(answer): AskReport => ({ phase: 'answered', answer }),
		(failure: unknown): AskReport => {
			console.warn('what the menu bar asked was not answered', failure);
			return { phase: 'failed', failure: failure instanceof AskFailure ? failure.kind : 'not_sent' };
		}
	);
	await events.emit(menuBarAskStateEvent, report);
}
