import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test';
import { blockedReason } from './blocked-reason';
import { blockedSendRefuser, type BlockedSendChecking } from './blocked-send';

const actor = { kind: 'buzz-secret', secret: 'a-held-secret' };
const blockCheckSkipped = 'a write to a conversation went through without a block check';
const blockedDirectConversation = { kind: 'dm', participantExternalIDs: ['npub-sender', 'npub-blocked'], isWithTheAgent: false };
const memberIDsByExternalID = new Map([
	['npub-sender', 'member-sender'],
	['npub-blocked', 'member-blocked'],
	['npub-colleague', 'member-colleague']
]);

type Conversation = { kind: string; participantExternalIDs: string[]; isWithTheAgent: boolean };

type Knowing = { lookupFailure?: Error; chatdStatus?: number; maxKnownConversations?: number };

function checkingThatKnows(counterparts: string[], conversation: Conversation | null, knowing: Knowing = {}) {
	const { lookupFailure, chatdStatus = 200, maxKnownConversations } = knowing;
	const askedChatd: { capability: string; body: Record<string, unknown> }[] = [];
	const checking: BlockedSendChecking = {
		maxKnownConversations,
		counterpartsOf: async () => {
			if (lookupFailure) throw lookupFailure;
			return new Set(counterparts);
		},
		askChatd: async (capability, body) => {
			askedChatd.push({ capability, body });
			if (chatdStatus >= 300) return { status: chatdStatus, body: { error: 'chatd is restarting' } };
			return { status: 200, body: { conversations: conversation ? [conversation] : [] } };
		},
		memberIDsOf: async (externalIDs) =>
			new Map(
				externalIDs.flatMap((externalID): [string, string][] => {
					const memberID = memberIDsByExternalID.get(externalID);
					return memberID ? [[externalID, memberID]] : [];
				})
			)
	};
	return { askedChatd, refusalOf: blockedSendRefuser(checking) };
}

describe('a message a member sends', () => {
	const errors = spyOn(console, 'error').mockImplementation(() => {});

	afterEach(() => {
		errors.mockClear();
	});

	afterAll(() => {
		errors.mockRestore();
	});

	test('goes through without asking the messenger when the sender has no block either way', async () => {
		const { askedChatd, refusalOf } = checkingThatKnows([], null);

		expect(await refusalOf('member-sender', 'dm-1', actor)).toBeUndefined();
		expect(askedChatd).toEqual([]);
	});

	test('goes through in a group where someone blocked the sender', async () => {
		const { refusalOf } = checkingThatKnows(['member-blocked'], {
			kind: 'group',
			participantExternalIDs: ['npub-sender', 'npub-blocked', 'npub-colleague'],
			isWithTheAgent: false
		});

		expect(await refusalOf('member-sender', 'channel-1', actor)).toBeUndefined();
	});

	test('goes through in a direct conversation of three that holds a blocked pair', async () => {
		const { refusalOf } = checkingThatKnows(['member-blocked'], {
			kind: 'dm',
			participantExternalIDs: ['npub-sender', 'npub-blocked', 'npub-colleague'],
			isWithTheAgent: false
		});

		expect(await refusalOf('member-sender', 'dm-three', actor)).toBeUndefined();
	});

	test('goes through in a direct conversation with the agent', async () => {
		const { refusalOf } = checkingThatKnows(['member-blocked'], {
			kind: 'dm',
			participantExternalIDs: ['npub-sender', 'npub-agent'],
			isWithTheAgent: true
		});

		expect(await refusalOf('member-sender', 'dm-agent', actor)).toBeUndefined();
	});

	test('goes through in a direct conversation with a colleague nobody blocked', async () => {
		const { refusalOf } = checkingThatKnows(['member-blocked'], {
			kind: 'dm',
			participantExternalIDs: ['npub-sender', 'npub-colleague'],
			isWithTheAgent: false
		});

		expect(await refusalOf('member-sender', 'dm-colleague', actor)).toBeUndefined();
	});

	test('is refused in a direct conversation with a blocked colleague', async () => {
		const { askedChatd, refusalOf } = checkingThatKnows(['member-blocked'], {
			kind: 'dm',
			participantExternalIDs: ['npub-sender', 'npub-blocked'],
			isWithTheAgent: false
		});

		expect(await refusalOf('member-sender', 'dm-blocked', actor)).toEqual({
			status: 403,
			body: { error: 'this conversation does not take messages', reason: blockedReason }
		});
		expect(askedChatd).toEqual([
			{ capability: 'person.conversations.list', body: { actor, conversationIDs: ['dm-blocked'] } }
		]);
	});

	test('goes through, and says so, when the record cannot say who is blocked', async () => {
		const { askedChatd, refusalOf } = checkingThatKnows([], null, {
			lookupFailure: new Error('the central plane answered 404 for /api/agent/member-blocks')
		});

		expect(await refusalOf('member-sender', 'dm-blocked', actor)).toBeUndefined();
		expect(askedChatd).toEqual([]);
		expect(errors).toHaveBeenCalledWith(blockCheckSkipped, {
			memberID: 'member-sender',
			conversationID: 'dm-blocked',
			reason: 'the central plane answered 404 for /api/agent/member-blocks'
		});
	});
	test('goes through, and says so, when the messenger cannot list the conversation', async () => {
		const { refusalOf } = checkingThatKnows(['member-blocked'], blockedDirectConversation, { chatdStatus: 503 });

		expect(await refusalOf('member-sender', 'dm-blocked', actor)).toBeUndefined();
		expect(errors).toHaveBeenCalledWith(blockCheckSkipped, {
			memberID: 'member-sender',
			conversationID: 'dm-blocked',
			reason: 'the messenger answered 503 listing conversation dm-blocked'
		});
	});

	test('lists a direct conversation once and remembers who is in it', async () => {
		const { askedChatd, refusalOf } = checkingThatKnows(['member-blocked'], blockedDirectConversation);

		await refusalOf('member-sender', 'dm-blocked', actor);
		const second = await refusalOf('member-sender', 'dm-blocked', actor);

		expect(second?.status).toBe(403);
		expect(askedChatd).toHaveLength(1);
	});

	test('remembers a group as a group', async () => {
		const { askedChatd, refusalOf } = checkingThatKnows(['member-blocked'], {
			kind: 'group',
			participantExternalIDs: ['npub-sender', 'npub-blocked'],
			isWithTheAgent: false
		});

		await refusalOf('member-sender', 'channel-1', actor);
		expect(await refusalOf('member-sender', 'channel-1', actor)).toBeUndefined();
		expect(askedChatd).toHaveLength(1);
	});

	test('forgets the oldest conversation once it knows as many as it keeps', async () => {
		const { askedChatd, refusalOf } = checkingThatKnows(['member-blocked'], blockedDirectConversation, {
			maxKnownConversations: 1
		});

		await refusalOf('member-sender', 'dm-first', actor);
		await refusalOf('member-sender', 'dm-second', actor);
		await refusalOf('member-sender', 'dm-first', actor);

		expect(askedChatd.map((asked) => asked.body.conversationIDs)).toEqual([['dm-first'], ['dm-second'], ['dm-first']]);
	});

	test('does not remember a conversation the messenger could not list', async () => {
		const { askedChatd, refusalOf } = checkingThatKnows(['member-blocked'], blockedDirectConversation, { chatdStatus: 503 });

		await refusalOf('member-sender', 'dm-blocked', actor);
		await refusalOf('member-sender', 'dm-blocked', actor);

		expect(askedChatd).toHaveLength(2);
	});
});
