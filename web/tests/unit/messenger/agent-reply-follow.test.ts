import { describe, expect, test } from 'bun:test';
import type { ChannelInteraction, ChannelMessage } from '$lib/components/channel/channel-api';
import { messageArrivedEventKind } from '$lib/company-event';
import { agentReplyTimeoutMs } from '$lib/components/channel/agent-working';
import { saidEventKind, workingEventKind } from '$lib/messenger/agent-work';
import {
	followAfterEvent,
	followAfterRead,
	followSession,
	hidingDelayOf,
	isAwaitingReply,
	isReplyPossiblyIn,
	replyBubbleViewOf,
	replyLingerMilliseconds,
	sessionToContinue,
	type ReplyFollow
} from '$lib/messenger/agent-reply-follow';

const channelID = 'conversation-1';
const rootID = 'root-1';
const readerID = 'reader-1';
const startedAt = Date.parse('2026-12-21T01:00:00Z');
const session = { channelID, rootID, sentAt: '2026-12-21T01:00:00.000Z' };

function working(steps: { title: string; status: string }[], threadID = rootID) {
	return { kind: workingEventKind, conversationID: channelID, work: { threadID, deliveryID: 'delivery-1', steps } };
}

function said(messageID: string) {
	return { kind: saidEventKind, conversationID: channelID, work: { threadID: rootID, deliveryID: 'delivery-1', messageID } };
}

function message(id: string, change: Partial<ChannelMessage> = {}): ChannelMessage {
	return { id, threadRootId: rootID, sender: { id: 'agent', name: '김인턴' }, text: '답변입니다.', sentAt: session.sentAt, ...change };
}

function replied(follow: ReplyFollow, reply: ChannelMessage, now: number): ReplyFollow {
	return followAfterRead(follow, [message(rootID, { threadRootId: undefined, sender: { id: readerID, name: '이샘플' } }), reply], readerID, now);
}

describe('the reply bubble', () => {
	test('goes from dots to the steps, back to dots, to the reply, and then hides', () => {
		const sent = followSession(session);
		expect(replyBubbleViewOf(sent)).toEqual({ kind: 'work', steps: [] });

		const searching = followAfterEvent(sent, working([{ title: 'task_search', status: 'in_progress' }]), startedAt + 1000);
		expect(replyBubbleViewOf(searching)).toEqual({ kind: 'work', steps: [{ title: 'task_search', status: 'in_progress' }] });

		const between = followAfterEvent(searching, working([{ title: 'task_search', status: 'completed' }]), startedAt + 2000);
		expect(replyBubbleViewOf(between)).toEqual({ kind: 'work', steps: [] });

		const saidIt = followAfterEvent(between, said('reply-1'), startedAt + 3000);
		const answered = replied(saidIt, message('reply-1'), startedAt + 3000);
		expect(replyBubbleViewOf(answered)).toEqual({ kind: 'reply', message: message('reply-1') });
		expect(hidingDelayOf(answered, startedAt + 3000)).toBe(replyLingerMilliseconds);
		expect(hidingDelayOf(answered, startedAt + 3000 + replyLingerMilliseconds)).toBe(0);
	});

	test('keeps a reply that asks the reader something until it is tapped', () => {
		const interaction: ChannelInteraction = {
			interactionID: 'ask-1',
			kind: 'approval',
			options: [{ key: 'yes', label: '네', isRecommended: true }],
			targetID: readerID,
			targetName: '이샘플'
		};
		const asking = replied(followSession(session), message('reply-1', { interaction }), startedAt);
		expect(replyBubbleViewOf(asking).kind).toBe('reply');
		expect(hidingDelayOf(asking, startedAt + 60_000)).toBeUndefined();
	});

	test('follows only its own thread and never takes the reader for the agent', () => {
		const sent = followSession(session);
		const elsewhere = followAfterEvent(sent, working([{ title: 'mail_send', status: 'in_progress' }], 'root-2'), startedAt);
		expect(replyBubbleViewOf(elsewhere)).toEqual({ kind: 'work', steps: [] });
		const others = followAfterRead(sent, [message('reply-2', { threadRootId: 'root-2' }), message('mine', { sender: { id: readerID, name: '이샘플' } })], readerID, startedAt);
		expect(others).toBe(sent);
		expect(isReplyPossiblyIn(sent, { kind: messageArrivedEventKind, conversationID: channelID, threadRootID: rootID })).toBe(true);
		expect(isReplyPossiblyIn(sent, { kind: messageArrivedEventKind, conversationID: channelID, messageID: 'reply-1' })).toBe(true);
		expect(isReplyPossiblyIn(sent, { kind: messageArrivedEventKind, conversationID: channelID, threadRootID: 'root-2' })).toBe(false);
		expect(isReplyPossiblyIn(sent, { kind: messageArrivedEventKind, conversationID: 'conversation-2' })).toBe(false);
	});
});

describe('sending again while the bubble shows', () => {
	test('a send while the dots show goes under the same root', () => {
		expect(sessionToContinue(followSession(session))).toEqual({ channelID, rootID });
	});

	test('a send while the reply shows goes under the same root and brings the dots back', () => {
		const answered = replied(followSession(session), message('reply-1'), startedAt);
		expect(sessionToContinue(answered)).toEqual({ channelID, rootID });
		const again = followSession({ channelID, rootID, sentAt: '2026-12-21T01:01:00.000Z' }, answered);
		expect(again.rootID).toBe(rootID);
		expect(replyBubbleViewOf(again)).toEqual({ kind: 'work', steps: [] });
		expect(replied(again, message('reply-1'), startedAt + 60_000)).toBe(again);
		expect(replyBubbleViewOf(replied(again, message('reply-2'), startedAt + 60_000)).kind).toBe('reply');
	});

	test('the bubble reads for a reply only while it waits for one', () => {
		const sent = followSession(session);
		expect(isAwaitingReply(sent, startedAt + 1000)).toBe(true);
		expect(isAwaitingReply(sent, startedAt + agentReplyTimeoutMs)).toBe(false);
		expect(isAwaitingReply(replied(sent, message('reply-1'), startedAt), startedAt + 1000)).toBe(false);
	});

	test('a send after the bubble hid starts a new session', () => {
		expect(sessionToContinue(undefined)).toBeUndefined();
	});
});
