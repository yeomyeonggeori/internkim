import { describe, expect, test } from 'bun:test';
import {
	isAnswerAwaited,
	liveWorkAfterEvent,
	liveWorkLifetimeMilliseconds,
	liveWorkShownIn,
	liveWorkShownInTimeline,
	liveWorkStillHeard,
	promptEndedBy,
	saidEventKind,
	withWorkAwaited,
	workBubblesFromTheBottom,
	workingEventKind,
	type LiveWork
} from '$lib/messenger/agent-work';

const heardAt = Date.parse('2026-10-30T01:00:00Z');
const conversationID = 'conversation-1';
const nothingLoaded = new Set<string>();

function working(work: Record<string, unknown>) {
	return { kind: workingEventKind, conversationID, work: { threadID: conversationID, ...work } };
}

function said(work: Record<string, unknown>) {
	return { kind: saidEventKind, conversationID, work: { threadID: conversationID, ...work } };
}

function heard(events: ReturnType<typeof working>[]): LiveWork[] {
	return events.reduce<LiveWork[]>((works, event) => liveWorkAfterEvent(works, event, conversationID, heardAt), []);
}

describe('liveWorkAfterEvent', () => {
	test('work the relay addresses by platform reaches the conversation and thread the browser has open', () => {
		const event = {
			kind: workingEventKind,
			conversationID: `buzz:${conversationID}`,
			work: { threadID: `buzz:${conversationID}:message-1`, deliveryID: 'delivery-1', steps: [{ title: 'attendance_list', status: 'pending' }] }
		};
		const works = liveWorkAfterEvent([], event, conversationID, heardAt);
		expect(liveWorkShownIn(works, 'message-1', nothingLoaded).map((work) => work.steps[0]?.title)).toEqual(['attendance_list']);
	});

	test('each piece of work gets its own bubble with the steps it reported', () => {
		const works = heard([
			working({ deliveryID: 'turn-A', steps: [{ title: 'event_list', status: 'in_progress' }] }),
			working({ deliveryID: 'turn-B', steps: [{ title: 'mail_message_search', status: 'pending' }] })
		]);

		expect(liveWorkShownIn(works, conversationID, nothingLoaded)).toEqual([
			{ key: 'turn-A', steps: [{ title: 'event_list', status: 'in_progress' }] },
			{ key: 'turn-B', steps: [{ title: 'mail_message_search', status: 'in_progress' }] }
		]);
	});

	test('work in a browser names whose browser it is, and other work does not', () => {
		const requesterEmail = 'sample@example.com';
		const works = heard([
			working({ deliveryID: 'turn-A', requesterEmail, steps: [{ title: 'event_list', status: 'completed' }, { title: 'browser_act', status: 'in_progress' }] }),
			working({ deliveryID: 'turn-B', requesterEmail, steps: [{ title: 'event_list', status: 'in_progress' }] })
		]);

		expect(liveWorkShownIn(works, conversationID, nothingLoaded).map((work) => work.browserOf)).toEqual([requesterEmail, undefined]);
	});

	test('a step the host reported as started but not finished is shown running, and finished or failed steps keep their result', () => {
		const works = heard([
			working({
				deliveryID: 'turn-A',
				steps: [
					{ title: 'equip', status: 'completed' },
					{ title: 'event_add', status: 'failed' },
					{ title: 'company_settings_get', status: 'pending' }
				]
			})
		]);

		expect(liveWorkShownIn(works, conversationID, nothingLoaded)[0].steps.map((step) => step.status)).toEqual([
			'completed',
			'failed',
			'in_progress'
		]);
	});

	test('the first work reported takes over the bubble shown since the question was asked', () => {
		const works = heard([working({ promptID: 'message-1' }), working({ deliveryID: 'turn-A', steps: [] })]);

		expect(works.map((work) => work.key)).toEqual(['turn-A']);
	});

	test('steps with a status nobody defined are left out', () => {
		const works = heard([working({ deliveryID: 'turn-A', steps: [{ title: 'event_list', status: 'thinking' }] })]);

		expect(works[0].steps).toEqual([]);
	});

	test('events of another conversation leave the bubbles as they were', () => {
		const event = { ...working({ deliveryID: 'turn-A' }), conversationID: 'conversation-2' };

		expect(liveWorkAfterEvent([], event, conversationID, heardAt)).toEqual([]);
	});
});

describe('liveWorkShownIn', () => {
	test('a bubble becomes the message it said once that message is loaded, and work that goes on starts a fresh bubble', () => {
		const works = heard([
			working({ deliveryID: 'turn-A', steps: [{ title: 'event_list', status: 'completed' }] }),
			said({ deliveryID: 'turn-A', messageID: 'checkpoint-A', isStillWorking: true })
		]);

		expect(liveWorkShownIn(works, conversationID, nothingLoaded)).toEqual([
			{ key: 'turn-A', steps: [{ title: 'event_list', status: 'completed' }] }
		]);
		expect(liveWorkShownIn(works, conversationID, new Set(['checkpoint-A']))).toEqual([{ key: 'turn-A', steps: [] }]);
	});

	test('the final answer ends the bubble once it is loaded', () => {
		const works = heard([working({ deliveryID: 'turn-A' }), said({ deliveryID: 'turn-A', messageID: 'answer-A', isStillWorking: false })]);

		expect(liveWorkShownIn(works, conversationID, new Set(['answer-A']))).toEqual([]);
	});

	test('a message sent while work goes on adds no second bubble, and gets its own once that work has answered', () => {
		const works = heard([working({ deliveryID: 'turn-A' }), working({ promptID: 'message-2' })]);
		expect(liveWorkShownIn(works, conversationID, nothingLoaded).map((work) => work.key)).toEqual(['turn-A']);

		const answered = liveWorkAfterEvent(works, said({ deliveryID: 'turn-A', messageID: 'answer-A', isStillWorking: false }), conversationID, heardAt);
		expect(liveWorkShownIn(answered, conversationID, new Set(['answer-A'])).map((work) => work.key)).toEqual(['prompt:message-2']);
	});

	test('work that stops without saying anything ends its bubble at once', () => {
		const works = heard([working({ deliveryID: 'turn-A' }), said({ deliveryID: 'turn-A', isStillWorking: false })]);

		expect(works).toEqual([]);
	});

	test('a thread shows only the work whose answer lands in it', () => {
		const works = heard([working({ deliveryID: 'turn-A', threadID: 'message-7' })]);

		expect(liveWorkShownIn(works, 'message-7', nothingLoaded)).toHaveLength(1);
		expect(liveWorkShownIn(works, 'message-8', nothingLoaded)).toEqual([]);
		expect(liveWorkShownIn(works, undefined, nothingLoaded)).toEqual([]);
	});
});

describe('liveWorkShownInTimeline', () => {
	test('work answering in a thread nobody has opened yet shows in the timeline', () => {
		const works = heard([
			working({ deliveryID: 'turn-A', threadID: 'question-1', steps: [{ title: 'leave_list', status: 'in_progress' }] })
		]);

		expect(liveWorkShownInTimeline(works, undefined, nothingLoaded)).toEqual([
			{ key: 'turn-A', steps: [{ title: 'leave_list', status: 'in_progress' }] }
		]);
	});

	test('work answering in the open thread shows there and not again in the timeline', () => {
		const works = heard([working({ deliveryID: 'turn-A', threadID: 'question-1' }), working({ deliveryID: 'turn-B' })]);

		expect(liveWorkShownInTimeline(works, 'question-1', nothingLoaded).map((work) => work.key)).toEqual(['turn-B']);
	});

	test('the threaded answer ends the timeline bubble once it is loaded', () => {
		const works = heard([
			working({ deliveryID: 'turn-A', threadID: 'question-1' }),
			said({ deliveryID: 'turn-A', threadID: 'question-1', messageID: 'answer-A', isStillWorking: false })
		]);

		expect(liveWorkShownInTimeline(works, undefined, new Set(['answer-A']))).toEqual([]);
	});
});

describe('withWorkAwaited', () => {
	test('a message just sent to the agent shows a bubble before the agent reports any work', () => {
		expect(withWorkAwaited([], true)).toEqual([{ key: 'awaited', steps: [] }]);
	});

	test('reported work replaces the awaited bubble', () => {
		const shown = [{ key: 'turn-A', steps: [] }];

		expect(withWorkAwaited(shown, true)).toBe(shown);
	});

	test('nothing is shown when the agent is not awaited', () => {
		expect(withWorkAwaited([], false)).toEqual([]);
	});
});

test('work that is never heard from again is forgotten after its lifetime', () => {
	const works = heard([working({ deliveryID: 'turn-A' })]);

	expect(liveWorkStillHeard(works, heardAt + liveWorkLifetimeMilliseconds - 1)).toBe(works);
	expect(liveWorkStillHeard(works, heardAt + liveWorkLifetimeMilliseconds)).toEqual([]);
});

describe('no moment without a sign while the agent works', () => {
	const later = heardAt + liveWorkLifetimeMilliseconds - 1;

	test('a question told again keeps its work alive and starts no second bubble', () => {
		const works = heard([working({ promptID: 'message-1' }), working({ deliveryID: 'turn-A', steps: [{ title: 'event_list', status: 'completed' }] })]);
		const toldAgain = liveWorkAfterEvent(works, working({ promptID: 'message-1' }), conversationID, later);

		expect(liveWorkStillHeard(toldAgain, heardAt + liveWorkLifetimeMilliseconds)).toHaveLength(1);
		expect(liveWorkShownIn(toldAgain, conversationID, nothingLoaded)).toEqual([{ key: 'turn-A', steps: [{ title: 'event_list', status: 'completed' }] }]);
	});

	test('an answer that took no tool keeps the bubble until it is loaded, though its question has ended', () => {
		const works = heard([
			working({ promptID: 'message-1' }),
			said({ deliveryID: 'turn-A', messageID: 'answer-A', isStillWorking: false }),
			said({ promptID: 'message-1', isStillWorking: false })
		]);

		expect(liveWorkShownIn(works, conversationID, nothingLoaded)).toHaveLength(1);
		expect(liveWorkShownIn(works, conversationID, new Set(['answer-A']))).toEqual([]);
	});

	test('a question told again after its answer shows nothing more', () => {
		const works = heard([
			working({ promptID: 'message-1' }),
			said({ deliveryID: 'turn-A', messageID: 'answer-A', isStillWorking: false }),
			working({ promptID: 'message-1' })
		]);

		expect(liveWorkShownIn(works, conversationID, new Set(['answer-A']))).toEqual([]);
	});
});

describe('isAnswerAwaited', () => {
	const sent = { id: 'message-1', sentAt: '2026-10-30T01:00:00Z', isMine: true, isUnsent: false };
	const noneEnded = new Set<string>();

	test('the newest message being mine awaits an answer from the moment it is sent', () => {
		expect(isAnswerAwaited(sent, noneEnded, heardAt)).toBe(true);
		expect(isAnswerAwaited({ ...sent, isMine: false }, noneEnded, heardAt)).toBe(false);
		expect(isAnswerAwaited(undefined, noneEnded, heardAt)).toBe(false);
	});

	test('a message that never went out, was ended, or was sent long ago awaits nothing', () => {
		expect(isAnswerAwaited({ ...sent, isUnsent: true }, noneEnded, heardAt)).toBe(false);
		expect(isAnswerAwaited(sent, new Set(['message-1']), heardAt)).toBe(false);
		expect(isAnswerAwaited(sent, noneEnded, heardAt + liveWorkLifetimeMilliseconds)).toBe(false);
	});

	test('only the end of a question in this conversation ends it', () => {
		expect(promptEndedBy(said({ promptID: 'buzz:conversation-1:message-1', isStillWorking: false }), conversationID)).toBe('message-1');
		expect(promptEndedBy(said({ deliveryID: 'turn-A', isStillWorking: false }), conversationID)).toBeUndefined();
		expect(promptEndedBy(said({ promptID: 'message-1', isStillWorking: false }), 'conversation-2')).toBeUndefined();
	});
});

describe('workBubblesFromTheBottom', () => {
	test('a tool still running keeps one bubble', () => {
		const running = { key: 'turn-1', steps: [{ title: 'calendar_list', status: 'in_progress' as const }] };
		expect(workBubblesFromTheBottom([running])).toEqual([{ ...running, continuesAbove: false }]);
	});

	test('once every tool is done, the answer awaited continues beneath the tools', () => {
		const done = {
			key: 'turn-1',
			steps: [
				{ title: 'calendar_list', status: 'completed' as const },
				{ title: 'task_search', status: 'failed' as const }
			]
		};
		expect(workBubblesFromTheBottom([done])).toEqual([
			{ key: 'turn-1:answer', steps: [], continuesAbove: true },
			{ ...done, continuesAbove: false }
		]);
	});

	test('work not yet showing a tool stays a single waiting bubble', () => {
		const waiting = { key: 'awaited', steps: [] };
		expect(workBubblesFromTheBottom([waiting])).toEqual([{ ...waiting, continuesAbove: false }]);
	});

	test('the newest work is nearest the bottom', () => {
		const older = { key: 'turn-1', steps: [{ title: 'calendar_list', status: 'in_progress' as const }] };
		const newer = { key: 'turn-2', steps: [] };
		expect(workBubblesFromTheBottom([older, newer]).map((work) => work.key)).toEqual(['turn-2', 'turn-1']);
	});
});
