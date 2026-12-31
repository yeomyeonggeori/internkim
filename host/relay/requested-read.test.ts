import { describe, expect, test } from 'bun:test';
import { serveRequestedRead } from './requested-read';

function relayWhoseMembersAre(memberIDOfEmail: Record<string, string>) {
	const served: { memberID: string; capability: string; body: Record<string, unknown> }[] = [];
	const read = (offered: unknown) =>
		serveRequestedRead(
			{
				memberIDOfEmail: async (email) => memberIDOfEmail[email] ?? null,
				serveAsMember: async (capability, body, memberID) => {
					served.push({ memberID, capability, body });
					return { status: 200, body: {} };
				}
			},
			offered
		);
	return { served, read };
}

describe('a read asked for outside the screen', () => {
	test('is the call the requester\'s own screen makes, for all of the conversation', async () => {
		const { served, read } = relayWhoseMembersAre({ 'member@example.com': 'member-1' });

		const answered = await read({ requester: 'member@example.com', conversationID: 'channel-1' });

		expect(answered.status).toBe(200);
		expect(served).toEqual([{ memberID: 'member-1', capability: 'person.read_state.mark_all', body: { conversationIDs: ['channel-1'] } }]);
	});

	test('reaches up to one message, in its thread when it is a reply', async () => {
		const { served, read } = relayWhoseMembersAre({ 'member@example.com': 'member-1' });

		await read({ requester: 'member@example.com', conversationID: 'channel-1', messageID: 'event-1' });
		await read({ requester: 'member@example.com', conversationID: 'channel-1', messageID: 'event-2', threadMessageID: 'event-1' });

		expect(served).toEqual([
			{ memberID: 'member-1', capability: 'person.read_state.mark', body: { conversationID: 'channel-1', messageID: 'event-1' } },
			{ memberID: 'member-1', capability: 'person.read_state.mark', body: { conversationID: 'channel-1', messageID: 'event-2', parentID: 'event-1' } }
		]);
	});

	test('is refused to somebody who is no active member', async () => {
		const { served, read } = relayWhoseMembersAre({ 'member@example.com': 'member-1' });

		expect((await read({ requester: 'former@example.com', conversationID: 'channel-1' })).status).toBe(403);
		expect(served).toEqual([]);
	});

	test('is refused when it names nobody or no conversation', async () => {
		const { served, read } = relayWhoseMembersAre({ 'member@example.com': 'member-1' });

		for (const offered of [null, {}, { requester: 'member@example.com' }, { conversationID: 'channel-1' }]) {
			expect((await read(offered)).status).toBe(400);
		}
		expect(served).toEqual([]);
	});
});
