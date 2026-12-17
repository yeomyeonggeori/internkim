import { describe, expect, test } from 'bun:test';
import { changeTeller, readChange } from './changes';

const membersByExternalID = new Map([
	['alice-key', 'member-alice'],
	['bob-key', 'member-bob']
]);

async function membersAmong(externalIDs: string[]): Promise<Map<string, string>> {
	return new Map(externalIDs.flatMap((externalID) => {
		const memberID = membersByExternalID.get(externalID);
		return memberID ? [[externalID, memberID] as const] : [];
	}));
}

function tellerTelling() {
	const delivered: { event: Record<string, unknown>; audienceMemberIDs: string[] }[] = [];
	const tell = changeTeller({ memberIDsOf: membersAmong, deliver: (event, audienceMemberIDs) => delivered.push({ event, audienceMemberIDs }) });
	return { tell, delivered };
}

describe('a change chatd heard', () => {
	test('reaches the browsers of everyone in the conversation, the one who made it included', async () => {
		const { tell, delivered } = tellerTelling();
		const change = readChange({ subject: 'message', conversationID: 'dm-1', authorExternalID: 'bob-key', recipientExternalIDs: ['alice-key', 'bob-key', 'stranger-key'] });
		if (!change) throw new Error('a well-formed change was refused');

		expect(await tell(change)).toBe(2);
		expect(delivered).toEqual([{ event: { kind: 'message.changed', conversationID: 'dm-1' }, audienceMemberIDs: ['member-alice', 'member-bob'] }]);
	});

	test('to a channel reaches browsers as the channel having changed', async () => {
		const { tell, delivered } = tellerTelling();
		const change = readChange({ subject: 'channel', conversationID: 'group-1', recipientExternalIDs: ['alice-key'] });
		if (!change) throw new Error('a well-formed change was refused');
		await tell(change);
		expect(delivered.map(({ event }) => event.kind)).toEqual(['channel.changed']);
	});

	test('reaches nobody when nobody in it is a member', async () => {
		const { tell, delivered } = tellerTelling();
		const change = readChange({ subject: 'message', conversationID: 'dm-1', recipientExternalIDs: ['stranger-key'] });
		if (!change) throw new Error('a well-formed change was refused');
		expect(await tell(change)).toBe(0);
		expect(delivered).toEqual([]);
	});

	test('is refused without a conversation or with a subject it does not know', () => {
		expect(readChange({ subject: 'message', recipientExternalIDs: [] })).toBeNull();
		expect(readChange({ subject: 'reaction', conversationID: 'dm-1' })).toBeNull();
		expect(readChange(null)).toBeNull();
	});
});
