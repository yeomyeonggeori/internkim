import { describe, expect, test } from 'bun:test';
import {
	decideOnArrival,
	isReadAgainAfterArrival,
	messagesWithArrived,
	type ArrivalState
} from '$lib/components/channel/arrived-message-insert';
import type { CompanyEvent } from '$lib/company-event';
import type { ChannelMessage, ChannelMessageAttachment } from '$lib/components/channel/channel-api';

const sender = { id: 'member:sample', name: '이샘플' };

function messageAt(id: string, sentAt: string): ChannelMessage {
	return { id, sender, text: `said ${id}`, sentAt };
}

const earlier = messageAt('m-1', '2026-12-04T09:00:00.000Z');
const later = messageAt('m-3', '2026-12-04T09:10:00.000Z');

describe('messagesWithArrived', () => {
	test('puts a message newer than every other at the end', () => {
		const arrived = messageAt('m-4', '2026-12-04T09:20:00.000Z');

		expect(messagesWithArrived([earlier, later], arrived).map((message) => message.id)).toEqual(['m-1', 'm-3', 'm-4']);
	});

	test('puts a message between the two it was sent between', () => {
		const arrived = messageAt('m-2', '2026-12-04T09:05:00.000Z');

		expect(messagesWithArrived([earlier, later], arrived).map((message) => message.id)).toEqual(['m-1', 'm-2', 'm-3']);
	});

	test('puts a message older than every other at the start', () => {
		const arrived = messageAt('m-0', '2026-12-04T08:00:00.000Z');

		expect(messagesWithArrived([earlier, later], arrived).map((message) => message.id)).toEqual(['m-0', 'm-1', 'm-3']);
	});

	test('puts a message sent in the same instant after the one already shown', () => {
		const arrived = messageAt('m-2', later.sentAt);

		expect(messagesWithArrived([earlier, later], arrived).map((message) => message.id)).toEqual(['m-1', 'm-3', 'm-2']);
	});

	test('leaves the list as it was when the message is already in it', () => {
		const messages = [earlier, later];

		expect(messagesWithArrived(messages, { ...later, text: 'said again' })).toBe(messages);
	});

	test('shows a message arriving in an empty conversation', () => {
		expect(messagesWithArrived([], earlier)).toEqual([earlier]);
	});

	test('never changes the list it was given', () => {
		const messages = [earlier, later];

		messagesWithArrived(messages, messageAt('m-2', '2026-12-04T09:05:00.000Z'));

		expect(messages).toEqual([earlier, later]);
	});
});

describe('isReadAgainAfterArrival', () => {
	const agentExternalID = 'agent-sample';
	const fromAPerson = { ...earlier, sender: { ...sender, externalID: 'person-sample' } };

	test('a person\'s words alone need no second read', () => {
		expect(isReadAgainAfterArrival(fromAPerson, agentExternalID)).toBe(false);
	});

	test('a message with a file is read again so the file resolves', () => {
		const attachment: ChannelMessageAttachment = { kind: 'file', url: 'https://relay.example.com/media/a.pdf', filename: 'a.pdf' };
		expect(isReadAgainAfterArrival({ ...fromAPerson, attachments: [attachment] }, agentExternalID)).toBe(true);
	});

	test('a message from the agent is read again so its question arrives with it', () => {
		const fromTheAgent = { ...earlier, sender: { ...sender, externalID: agentExternalID } };
		expect(isReadAgainAfterArrival(fromTheAgent, agentExternalID)).toBe(true);
	});

	test('with no agent known, a sender with no messenger account is not taken for the agent', () => {
		expect(isReadAgainAfterArrival(earlier, undefined)).toBe(false);
	});
});

describe('decideOnArrival', () => {
	const fromAPerson: ChannelMessage = { ...messageAt('m-4', '2026-12-04T09:20:00.000Z'), sender: { ...sender, externalID: 'person-sample' } };
	const carrying: CompanyEvent = { kind: 'message.arrived', conversationID: 'c-1', messageID: 'm-4', message: { id: 'm-4' } };

	function stateWith(overrides: Partial<ArrivalState> = {}): ArrivalState {
		return {
			isShowingTheConversation: true,
			channelGeneration: () => 1,
			messages: () => [earlier, later],
			cachedMessages: () => [later],
			isReadUnderWay: () => false,
			isMine: () => false,
			agentExternalID: () => 'agent-sample',
			decode: async () => fromAPerson,
			...overrides
		};
	}

	test('an arrival without a message whose id is already shown still reads the conversation again', async () => {
		const edited: CompanyEvent = { kind: 'message.arrived', conversationID: 'c-1', messageID: later.id };

		expect(await decideOnArrival(edited, stateWith())).toEqual({ kind: 'read-again' });
	});

	test('an arrival while another conversation is still shown reads again', async () => {
		expect(await decideOnArrival(carrying, stateWith({ isShowingTheConversation: false }))).toEqual({ kind: 'read-again' });
	});

	test('a person\'s carried message is shown in place with no second read', async () => {
		expect(await decideOnArrival(carrying, stateWith())).toEqual({
			kind: 'show',
			messages: [earlier, later, fromAPerson],
			cachedMessages: [later, fromAPerson],
			isReadAgainToo: false
		});
	});

	test('a conversation with nothing kept for it keeps nothing for the carried message', async () => {
		const decision = await decideOnArrival(carrying, stateWith({ cachedMessages: () => undefined }));

		expect(decision).toMatchObject({ kind: 'show', cachedMessages: undefined, messages: [earlier, later, fromAPerson] });
	});

	test('a carried message joins an empty kept conversation', async () => {
		const decision = await decideOnArrival(carrying, stateWith({ cachedMessages: () => [] }));

		expect(decision).toMatchObject({ kind: 'show', cachedMessages: [fromAPerson] });
	});

	test('a carried message older than the last one shown takes its place before it', async () => {
		const older = { ...fromAPerson, sentAt: '2026-12-04T09:05:00.000Z' };
		const decision = await decideOnArrival(carrying, stateWith({ decode: async () => older }));

		expect(decision).toMatchObject({ kind: 'show', messages: [earlier, older, later] });
	});

	test('a carried message is still read again when a read is already under way', async () => {
		const decision = await decideOnArrival(carrying, stateWith({ isReadUnderWay: () => true }));

		expect(decision).toMatchObject({ kind: 'show', isReadAgainToo: true });
	});

	test('a carried message from the agent is shown and read again', async () => {
		const fromTheAgent = { ...fromAPerson, sender: { ...sender, externalID: 'agent-sample' } };
		const decision = await decideOnArrival(carrying, stateWith({ decode: async () => fromTheAgent }));

		expect(decision).toMatchObject({ kind: 'show', isReadAgainToo: true });
	});

	test('a carried message that cannot be decoded reads again', async () => {
		expect(await decideOnArrival(carrying, stateWith({ decode: async () => undefined }))).toEqual({ kind: 'read-again' });
	});

	test('a carried message whose decoding fails reads again', async () => {
		const decision = await decideOnArrival(carrying, stateWith({ decode: async () => Promise.reject(new Error('no people')) }));

		expect(decision).toEqual({ kind: 'read-again' });
	});

	test('the reader\'s own carried message reads again', async () => {
		expect(await decideOnArrival(carrying, stateWith({ isMine: () => true }))).toEqual({ kind: 'read-again' });
	});

	test('an arrival decoded after the conversation changed is ignored', async () => {
		let generation = 1;
		const decode = async () => {
			generation = 2;
			return fromAPerson;
		};

		expect(await decideOnArrival(carrying, stateWith({ channelGeneration: () => generation, decode }))).toEqual({ kind: 'ignore' });
	});

	test('the list read after decoding is the one the message joins', async () => {
		let shown = [earlier];
		const decode = async () => {
			shown = [earlier, later];
			return fromAPerson;
		};
		const decision = await decideOnArrival(carrying, stateWith({ messages: () => shown, decode }));

		expect(decision).toMatchObject({ kind: 'show', messages: [earlier, later, fromAPerson] });
	});
});
