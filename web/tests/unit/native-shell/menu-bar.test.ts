import { describe, expect, test } from 'bun:test';
import {
	answerMenuBar,
	menuBarAskEvent,
	menuBarAskStateEvent,
	menuBarAttendanceOf,
	menuBarClockEvent,
	menuBarOpenAnswerEvent,
	menuBarStateEvent,
	menuBarStateRequestedEvent,
	type AnswerPlace,
	type MenuBarAsk,
	type MenuBarClock,
	type MenuBarEvents,
	type MenuBarPage,
	type MenuBarState,
	type TodayForMenuBar
} from '../../../src/lib/native-shell/menu-bar';
import type { AttendanceEvent, AttendanceKind } from '../../../src/routes/attendance/attendance-context.svelte';
import { computeDayEvents } from '../../../src/routes/attendance/shared/attendance-day-events';
import { AskFailure } from '../../../src/lib/voice/ask-the-agent';

const knownState: MenuBarState = {
	hostVersion: '0.0.2+3',
	attendance: { nextKind: 'clock_out', locations: [{ id: 'office', name: '본사' }], asksFirst: false, workedSeconds: 13335, currentLocationID: 'office' },
	speechReadiness: 1
};

function pageWith(overrides: Partial<MenuBarPage>): MenuBarPage {
	return {
		readState: async () => knownState,
		clock: async () => {},
		ask: async () => ({ messageID: 'answer-1' }),
		openAnswer: async () => {},
		...overrides
	};
}

type FakeShell = {
	events: MenuBarEvents;
	send: (event: string, payload?: unknown) => void;
	emitted: { event: string; state: unknown }[];
};

function fakeShell(): FakeShell {
	const handlers = new Map<string, (payload: unknown) => void>();
	const emitted: { event: string; state: unknown }[] = [];
	return {
		events: {
			listen: async (event, handler) => {
				handlers.set(event, handler);
				return () => handlers.delete(event);
			},
			emit: async (event, state) => {
				emitted.push({ event, state });
			}
		},
		send: (event, payload) => handlers.get(event)?.(payload),
		emitted
	};
}

function settle(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

const now = new Date('2026-12-16T09:30:00+09:00');

function clock(kind: AttendanceKind, occurredAt: string): AttendanceEvent {
	return {
		id: occurredAt,
		email: 'member1@example.com',
		displayName: '이샘플',
		kind,
		occurredAt,
		localDate: '2026-12-16',
		localTime: occurredAt.slice(11, 19),
		timeZoneAtEvent: 'Asia/Seoul',
		source: 'web',
		resultPostID: ''
	};
}

function today(overrides: Partial<TodayForMenuBar>): TodayForMenuBar {
	return {
		summary: {},
		isShowingStored: false,
		nextKind: 'clock_in',
		locations: [],
		clockInNobodyClosed: undefined,
		day: computeDayEvents('2026-12-16', []),
		currentLocationID: '',
		...overrides
	};
}

describe('the page answering the Mac menu bar', () => {
	test('tells the menu bar what it knows when the menu opens', async () => {
		const shell = fakeShell();
		await answerMenuBar(shell.events, pageWith({}));
		shell.send(menuBarStateRequestedEvent);
		await settle();
		expect(shell.emitted).toEqual([{ event: menuBarStateEvent, state: { ...knownState, takesAsks: true } }]);
	});

	test('records the clock the menu bar asks for, then tells it the new state', async () => {
		const shell = fakeShell();
		const clocked: MenuBarClock[] = [];
		await answerMenuBar(shell.events, pageWith({
			clock: async (request) => {
				clocked.push(request);
			}
		}));
		shell.send(menuBarClockEvent, { kind: 'clock_in', locationID: 'office' });
		await settle();
		expect(clocked).toEqual([{ kind: 'clock_in', locationID: 'office' }]);
		expect(shell.emitted.map((sent) => sent.event)).toEqual([menuBarStateEvent]);
	});

	test('records nothing for a request it cannot read', async () => {
		const shell = fakeShell();
		const clocked: MenuBarClock[] = [];
		await answerMenuBar(shell.events, pageWith({
			clock: async (request) => {
				clocked.push(request);
			}
		}));
		shell.send(menuBarClockEvent, { kind: 'lunch', locationID: '' });
		await settle();
		expect(clocked).toEqual([]);
	});

	test('says it is working on what the menu bar asked, what it heard, then where the answer is', async () => {
		const shell = fakeShell();
		const asked: MenuBarAsk[] = [];
		await answerMenuBar(shell.events, pageWith({
			ask: async (question, heard) => {
				asked.push(question);
				heard('내일 일정 알려줘');
				return { messageID: 'answer-1' };
			}
		}));
		shell.send(menuBarAskEvent, { kind: 'recording', recording: { contentBase64: 'UklGRg==', contentType: 'audio/wav' } });
		await settle();
		expect(asked).toHaveLength(1);
		expect(shell.emitted).toEqual([
			{ event: menuBarAskStateEvent, state: { phase: 'working' } },
			{ event: menuBarAskStateEvent, state: { phase: 'working', question: '내일 일정 알려줘' } },
			{ event: menuBarAskStateEvent, state: { phase: 'answered', answer: { messageID: 'answer-1' } } }
		]);
	});

	test('says why the question failed', async () => {
		const shell = fakeShell();
		let failure: Error = new AskFailure('no_answer', 'the agent did not answer within ten minutes');
		await answerMenuBar(shell.events, pageWith({ ask: async () => Promise.reject(failure) }));
		shell.send(menuBarAskEvent, { kind: 'text', text: '내일 일정 알려줘' });
		await settle();
		expect(shell.emitted.at(-1)).toEqual({ event: menuBarAskStateEvent, state: { phase: 'failed', failure: 'no_answer' } });
		failure = new Error('the bridge is down');
		shell.send(menuBarAskEvent, { kind: 'text', text: '내일 일정 알려줘' });
		await settle();
		expect(shell.emitted.at(-1)).toEqual({ event: menuBarAskStateEvent, state: { phase: 'failed', failure: 'not_sent' } });
	});

	test('opens only an answer the menu bar names', async () => {
		const shell = fakeShell();
		const opened: AnswerPlace[] = [];
		await answerMenuBar(shell.events, pageWith({ openAnswer: async (answer) => void opened.push(answer) }));
		shell.send(menuBarOpenAnswerEvent, { messageID: 'answer-1' });
		shell.send(menuBarOpenAnswerEvent, { messageID: '' });
		await settle();
		expect(opened).toEqual([{ messageID: 'answer-1' }]);
	});

	test('asks nothing for a question it cannot read', async () => {
		const shell = fakeShell();
		const asked: MenuBarAsk[] = [];
		await answerMenuBar(shell.events, pageWith({
			ask: async (question) => {
				asked.push(question);
				return { messageID: 'answer-1' };
			}
		}));
		shell.send(menuBarAskEvent, { kind: 'text', text: '   ' });
		await settle();
		expect(asked).toEqual([]);
		expect(shell.emitted).toEqual([]);
	});

	test('stops listening when the page stops', async () => {
		const shell = fakeShell();
		const stop = await answerMenuBar(shell.events, pageWith({}));
		stop();
		shell.send(menuBarStateRequestedEvent);
		await settle();
		expect(shell.emitted).toEqual([]);
	});
});

describe('the attendance the menu bar shows', () => {
	test('is nothing until the page has read today, and nothing while it shows a stored day', () => {
		expect(menuBarAttendanceOf(today({ summary: null }), now)).toBeNull();
		expect(menuBarAttendanceOf(today({ isShowingStored: true }), now)).toBeNull();
	});

	test('names each place by its id and name only', () => {
		const office = { id: 'office', name: '본사', color: 'blue', isDefault: true };
		expect(menuBarAttendanceOf(today({ locations: [office] }), now)?.locations).toEqual([{ id: 'office', name: '본사' }]);
	});

	test('counts the seconds worked today up to now, the open shift included', () => {
		const day = computeDayEvents('2026-12-16', [
			clock('clock_in', '2026-12-16T08:00:00+09:00'),
			clock('clock_out', '2026-12-16T08:30:00+09:00'),
			clock('clock_in', '2026-12-16T09:00:00+09:00')
		], { now });
		expect(menuBarAttendanceOf(today({ nextKind: 'clock_out', day }), now)?.workedSeconds).toBe(3600);
	});

	test('asks first only for a clock-in that must close an earlier day', () => {
		const stillOpen = { localDate: '2026-12-15' };
		expect(menuBarAttendanceOf(today({ clockInNobodyClosed: stillOpen }), now)?.asksFirst).toBe(true);
		expect(menuBarAttendanceOf(today({ nextKind: 'clock_out', clockInNobodyClosed: stillOpen }), now)?.asksFirst).toBe(false);
		expect(menuBarAttendanceOf(today({}), now)?.asksFirst).toBe(false);
	});

	test('names the place of the open shift only while clocked in', () => {
		expect(menuBarAttendanceOf(today({ nextKind: 'clock_out', currentLocationID: 'office' }), now)?.currentLocationID).toBe('office');
		expect(menuBarAttendanceOf(today({ nextKind: 'clock_out', currentLocationID: '' }), now)?.currentLocationID).toBeNull();
		expect(menuBarAttendanceOf(today({ nextKind: 'clock_in', currentLocationID: 'office' }), now)?.currentLocationID).toBeNull();
	});
});
