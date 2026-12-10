import { describe, expect, test } from 'bun:test';
import { replyTargetOf, type ReplyTargetAsked } from '../../../../supabase/functions/_shared/reply-target.ts';

const groupMessage: ReplyTargetAsked = {
	category: 'message',
	conversationID: 'channel-a',
	conversationKind: 'group',
	senderID: 'member-2',
	senderIsTheAgent: false
};

describe('where a reply from a notification goes', () => {
	test('a notification that is not a message has nowhere to reply', () => {
		expect(replyTargetOf({ ...groupMessage, category: 'task' })).toBeUndefined();
	});

	test('a message whose kind of conversation is not known has nowhere to reply', () => {
		expect(replyTargetOf({ ...groupMessage, conversationKind: undefined })).toBeUndefined();
		expect(replyTargetOf({ ...groupMessage, conversationKind: 'channel' })).toBeUndefined();
	});

	test('a message that names no conversation has nowhere to reply', () => {
		expect(replyTargetOf({ ...groupMessage, conversationID: '' })).toBeUndefined();
	});

	test('a direct message from someone who is not a member has nowhere to reply', () => {
		expect(replyTargetOf({ ...groupMessage, conversationKind: 'dm', senderID: '' })).toBeUndefined();
	});

	test('a direct message replies to the member who wrote it', () => {
		expect(replyTargetOf({ ...groupMessage, conversationID: 'dm-a', conversationKind: 'dm' })).toEqual({
			conversationID: 'dm-a',
			kind: 'dm',
			senderID: 'member-2'
		});
	});

	test('a direct message from the agent replies to the agent, naming no sender', () => {
		expect(
			replyTargetOf({ ...groupMessage, conversationID: 'dm-agent', conversationKind: 'dm', senderID: '', senderIsTheAgent: true })
		).toEqual({ conversationID: 'dm-agent', kind: 'agent', senderID: '' });
	});

	test('a group message the agent wrote still replies to the conversation', () => {
		expect(replyTargetOf({ ...groupMessage, senderID: '', senderIsTheAgent: true })).toEqual({
			conversationID: 'channel-a',
			kind: 'group',
			senderID: ''
		});
	});

	test('a group message replies to the conversation, whether or not its writer is a member', () => {
		expect(replyTargetOf(groupMessage)).toEqual({ conversationID: 'channel-a', kind: 'group', senderID: 'member-2' });
		expect(replyTargetOf({ ...groupMessage, senderID: '' })).toEqual({
			conversationID: 'channel-a',
			kind: 'group',
			senderID: ''
		});
	});
});
