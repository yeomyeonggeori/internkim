import { describe, expect, test } from 'bun:test';
import { isChannelArchiveCapability, serveChannelArchive, type ChannelArchiveAction } from './channel-archive';

function askingThatAnswers(answered: { status: number; body: unknown }, email: string | null = 'sample@example.com') {
	const reads: string[] = [];
	const changes: { requesterEmail: string; channelID: string; action: ChannelArchiveAction }[] = [];
	return {
		reads,
		changes,
		asking: {
			emailOf: async () => email,
			read: async (requesterEmail: string) => {
				reads.push(requesterEmail);
				return answered;
			},
			change: async (requesterEmail: string, channelID: string, action: ChannelArchiveAction) => {
				changes.push({ requesterEmail, channelID, action });
				return answered;
			}
		}
	};
}

describe('a channel archive call', () => {
	test('is recognized by its four capabilities and no other', () => {
		for (const capability of ['person.channel.archive', 'person.channel.restore', 'person.channel.archived.delete', 'person.channels.archived.list']) {
			expect(isChannelArchiveCapability(capability)).toBe(true);
		}
		expect(isChannelArchiveCapability('person.channel.delete')).toBe(false);
		expect(isChannelArchiveCapability('toString')).toBe(false);
	});

	test('asks admind to archive the named channel as the member who asked', async () => {
		const { asking, changes } = askingThatAnswers({ status: 200, body: {} });

		const served = await serveChannelArchive(asking, 'person.channel.archive', { conversationID: 'channel-1' });

		expect(served).toEqual({ status: 200, body: {} });
		expect(changes).toEqual([{ requesterEmail: 'sample@example.com', channelID: 'channel-1', action: 'archive' }]);
	});

	test('restores and deletes through the same door', async () => {
		const { asking, changes } = askingThatAnswers({ status: 200, body: {} });

		await serveChannelArchive(asking, 'person.channel.restore', { conversationID: 'channel-1' });
		await serveChannelArchive(asking, 'person.channel.archived.delete', { conversationID: 'channel-1' });

		expect(changes.map((change) => change.action)).toEqual(['restore', 'delete']);
	});

	test('reads the archived channels as the member who asked', async () => {
		const { asking, reads } = askingThatAnswers({ status: 200, body: { channels: [] } });

		const served = await serveChannelArchive(asking, 'person.channels.archived.list', {});

		expect(served).toEqual({ status: 200, body: { channels: [] } });
		expect(reads).toEqual(['sample@example.com']);
	});

	test('passes on why admind refused', async () => {
		const { asking } = askingThatAnswers({ status: 403, body: 'only an owner may archive\n' });

		const served = await serveChannelArchive(asking, 'person.channel.archive', { conversationID: 'channel-1' });

		expect(served).toEqual({ status: 403, body: { error: 'only an owner may archive' } });
	});

	test('asks nobody when the channel is not named or the member has no address', async () => {
		const unnamed = askingThatAnswers({ status: 200, body: {} });
		const addressless = askingThatAnswers({ status: 200, body: {} }, null);

		expect((await serveChannelArchive(unnamed.asking, 'person.channel.archive', {})).status).toBe(400);
		expect((await serveChannelArchive(addressless.asking, 'person.channel.archive', { conversationID: 'channel-1' })).status).toBe(409);
		expect(unnamed.changes).toEqual([]);
		expect(addressless.changes).toEqual([]);
	});
});
