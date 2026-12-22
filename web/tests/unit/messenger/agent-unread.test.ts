import { describe, expect, test } from 'bun:test';
import type { ChannelSummary } from '../../../src/lib/components/channel/channel-api';
import { agentUnreadBySession, agentUnreadCount, latestUnreadAgentSession, messengerUnreadTotal } from '../../../src/lib/messenger/unread-total';

const exactly = (value: number) => ({ status: 'exact' as const, value });
const agentDirectMessage = (unread: number): ChannelSummary => ({ id: 'agent-dm', name: '김인턴', kind: 'dm', isWithTheAgent: true, unread: exactly(unread) });
const channel = (id: string, unread: number): ChannelSummary => ({ id, name: id, kind: 'group', unread: exactly(unread) });
const entry = (id: string, conversationID: string, threadRootId?: string, isUnread = true) => ({ id, conversationID, isUnread, threadRootId });
const nobodyMuted = new Set<string>();
const noTemporarySessions = new Set<string>();

describe('unread messages from the agent', () => {
	test('counts the agent direct message the way the messenger counts a conversation', () => {
		const conversations = [agentDirectMessage(1), channel('channel-1', 2)];
		const entries = [entry('root-1', 'agent-dm'), entry('reply-1', 'agent-dm', 'session-1'), entry('reply-2', 'agent-dm', 'session-2'), entry('mention', 'channel-1')];
		expect(agentUnreadCount(conversations, entries, noTemporarySessions)).toBe(3);
		expect(messengerUnreadTotal(conversations, entries, nobodyMuted)).toBe(2);
	});

	test('counts nothing without an agent direct message', () => {
		expect(agentUnreadCount([channel('channel-1', 4)], [entry('mention', 'channel-1')], noTemporarySessions)).toBe(0);
		expect(agentUnreadBySession([channel('channel-1', 4)], [entry('mention', 'channel-1')], noTemporarySessions).size).toBe(0);
	});

	test('groups unread agent replies by the session they answer', () => {
		const entries = [
			entry('reply-1', 'agent-dm', 'session-1'),
			entry('reply-2', 'agent-dm', 'session-1'),
			entry('reply-3', 'agent-dm', 'session-2', false),
			entry('root-1', 'agent-dm'),
			entry('elsewhere', 'channel-1', 'session-1')
		];
		const bySession = agentUnreadBySession([agentDirectMessage(0), channel('channel-1', 0)], entries, noTemporarySessions);
		expect([...bySession]).toEqual([
			['session-1', 2],
			['root-1', 1]
		]);
	});

	test('names the session holding the newest unread answer', () => {
		const at = (minute: number, ...of: Parameters<typeof entry>) => ({ ...entry(...of), sentAt: `2026-12-22T09:0${minute}:00Z` });
		const entries = [
			at(1, 'reply-1', 'agent-dm', 'session-1'),
			at(3, 'reply-2', 'agent-dm', 'session-2'),
			at(4, 'reply-3', 'agent-dm', 'session-3', false),
			at(5, 'reply-4', 'agent-dm', 'temporary-session'),
			at(6, 'elsewhere', 'channel-1', 'session-1')
		];
		const latest = latestUnreadAgentSession([agentDirectMessage(0), channel('channel-1', 0)], entries, new Set(['temporary-session']));
		expect(latest).toBe('session-2');
		expect(latestUnreadAgentSession([agentDirectMessage(0)], [], noTemporarySessions)).toBeUndefined();
	});

	test('leaves temporary sessions out of the count and the sessions', () => {
		const conversations = [agentDirectMessage(0)];
		const entries = [entry('reply-1', 'agent-dm', 'kept-session'), entry('reply-2', 'agent-dm', 'temporary-session'), entry('temporary-root', 'agent-dm')];
		const temporaryRootIDs = new Set(['temporary-session', 'temporary-root']);

		expect(agentUnreadCount(conversations, entries, temporaryRootIDs)).toBe(1);
		expect([...agentUnreadBySession(conversations, entries, temporaryRootIDs)]).toEqual([['kept-session', 1]]);
	});
});
