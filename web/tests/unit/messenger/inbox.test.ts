import { afterAll, describe, expect, mock, test } from 'bun:test';

const asked: { capability: string; body?: Record<string, unknown> }[] = [];

const hostBridge = { ...(await import('../../../src/lib/host-bridge')) };

afterAll(() => {
	mock.module('../../../src/lib/host-bridge', () => hostBridge);
});

mock.module('../../../src/lib/host-bridge', () => ({
	...hostBridge,
	onCompanyEvent: () => () => undefined,
	callCompanyApp: async ({ capability, body }: { capability: string; body?: Record<string, unknown> }) => {
		asked.push({ capability, body });
		if (capability !== 'person.inbox.list') return { status: 200, body: {} };
		return {
			status: 200,
			body: {
				items: [
					{
						reason: 'thread_reply',
						isUnread: true,
						message: {
							id: 'reply-1',
							conversationID: 'channel-1',
							parentID: 'root-1',
							authorExternalID: 'person-a',
							body: '고쳤어요',
							postedAt: '2026-10-12T05:00:00.000Z'
						}
					}
				],
				hasMoreBefore: true
			}
		};
	}
}));

const { fetchInbox, markReadThrough } = await import('../../../src/lib/messenger/messenger-api');

describe('the inbox over the company bridge', () => {
	test('asks person.inbox.list and keeps why each message is there, and whether it is unread', async () => {
		asked.length = 0;

		const inbox = await fetchInbox();

		expect(asked).toEqual([{ capability: 'person.inbox.list', body: undefined }]);
		expect(inbox.hasMoreBefore).toBe(true);
		expect(inbox.items).toEqual([
			{
				reason: 'thread_reply',
				isUnread: true,
				message: {
					id: 'reply-1',
					channelID: 'channel-1',
					parentID: 'root-1',
					author: { externalID: 'person-a' },
					body: '고쳤어요',
					postedAt: '2026-10-12T05:00:00.000Z',
					attachments: []
				}
			}
		]);
	});

	test('asked for the page before a moment, sends that moment', async () => {
		asked.length = 0;

		await fetchInbox({ until: '2026-10-12T04:00:00.000Z' });

		expect(asked).toEqual([{ capability: 'person.inbox.list', body: { until: '2026-10-12T04:00:00.000Z' } }]);
	});

	test('asked with muted conversations, sends them sorted and deduplicated and omits empty sets', async () => {
		asked.length = 0;

		await fetchInbox({ excludeConversationIDs: new Set() });
		await fetchInbox({ until: '2026-10-12T04:00:00.000Z', excludeConversationIDs: ['channel-b', 'channel-a', 'channel-b'] });

		expect(asked).toEqual([
			{ capability: 'person.inbox.list', body: undefined },
			{
				capability: 'person.inbox.list',
				body: { until: '2026-10-12T04:00:00.000Z', excludeConversationIDs: ['channel-a', 'channel-b'] }
			}
		]);
	});

	test('asked for unread only, says so and nothing else', async () => {
		asked.length = 0;

		await fetchInbox({ isUnreadOnly: true });
		await fetchInbox({ isUnreadOnly: false });

		expect(asked).toEqual([
			{ capability: 'person.inbox.list', body: { unreadOnly: true } },
			{ capability: 'person.inbox.list', body: undefined }
		]);
	});

	test('marks a thread read through the reply seen, naming its root alongside its conversation', async () => {
		asked.length = 0;

		await markReadThrough('channel-1', 'reply-1', 'root-1');

		expect(asked).toEqual([
			{
				capability: 'person.read_state.mark',
				body: { conversationID: 'channel-1', messageID: 'reply-1', parentID: 'root-1' }
			}
		]);
	});
});
