import { describe, expect, test } from 'bun:test';
import { messengerUnreadTotal } from '../../../src/lib/messenger/unread-total';
import type { ChannelSummary } from '../../../src/lib/components/channel/channel-api';
import { blockablePartnerOf, blockedConversationIDsOf, withoutBlockedConversations, withoutBlockedDirectMessages, withoutBlockedPartners } from '../../../src/lib/messenger/blocked-direct-messages';

const parkMemberID = '10000000-0000-4000-8000-000000000002';
const withPark: ChannelSummary = { id: 'dm-park', name: '박예시', kind: 'dm', counterpart: { memberID: parkMemberID, externalID: 'park' } };
const withChoi: ChannelSummary = { id: 'dm-choi', name: '최견본', kind: 'dm', counterpart: { memberID: '10000000-0000-4000-8000-000000000003' } };
const withTheAgent: ChannelSummary = { id: 'dm-agent', name: '김인턴', kind: 'dm', counterpart: { memberID: parkMemberID, isAgent: true } };
const channel: ChannelSummary = { id: 'channel-1', name: '광장', kind: 'group' };

describe('who a conversation can block', () => {
	test('the colleague on the other side of a direct conversation', () => {
		expect(blockablePartnerOf(withPark)).toEqual({ memberID: parkMemberID, name: '박예시' });
	});

	test('nobody in a channel, with the agent, or with someone the company does not know as a member', () => {
		const withAStranger: ChannelSummary = { id: 'dm-stranger', name: '외부', kind: 'dm', counterpart: { externalID: 'stranger' } };
		expect([channel, withTheAgent, withAStranger, undefined].map(blockablePartnerOf)).toEqual([undefined, undefined, undefined, undefined]);
	});
});

describe('which conversations the list keeps once someone is blocked', () => {
	test('leaves out the direct conversation with the blocked colleague and keeps the rest', () => {
		const kept = withoutBlockedPartners([channel, withPark, withChoi, withTheAgent], new Set([parkMemberID]));

		expect(kept.map((conversation) => conversation.id)).toEqual(['channel-1', 'dm-choi', 'dm-agent']);
	});

	test('leaves out the inbox entries of the conversation with the blocked colleague', () => {
		const blockedConversationIDs = blockedConversationIDsOf([channel, withPark, withChoi, withTheAgent], new Set([parkMemberID]));
		const entries = [
			{ id: 'entry-1', conversationID: 'dm-park' },
			{ id: 'entry-2', conversationID: 'dm-choi' },
			{ id: 'entry-3', conversationID: 'channel-1' }
		];

		expect(withoutBlockedConversations(entries, blockedConversationIDs).map((entry) => entry.id)).toEqual(['entry-2', 'entry-3']);
	});
});

describe('what the messenger unread count leaves out once someone is blocked', () => {
	test('neither the blocked colleague\'s conversation nor its inbox entries count', () => {
		const unreadWithPark: ChannelSummary = { ...withPark, unread: { status: 'exact', value: 2 } };
		const unreadWithChoi: ChannelSummary = { ...withChoi, unread: { status: 'exact', value: 1 } };
		const entries = [
			{ conversationID: 'dm-park', isUnread: true, threadRootId: 'park-root' },
			{ conversationID: 'dm-choi', isUnread: true, threadRootId: 'choi-root' }
		];
		const heard = withoutBlockedDirectMessages([channel, unreadWithPark, unreadWithChoi], entries, new Set([parkMemberID]));

		expect(messengerUnreadTotal(heard.conversations, heard.inboxEntries, new Set())).toBe(2);
	});
});
