import { mock } from 'bun:test';
import type { InboxEntry } from '../../../src/lib/messenger/channel-over-bridge';
import type { InboxPageRequest } from '../../../src/lib/messenger/messenger-api';

const passThrough = <Value>(value: Value): Value => value;
Reflect.set(globalThis, '$state', Object.assign(passThrough, { raw: passThrough }));
Reflect.set(globalThis, '$derived', passThrough);

function entry(id: string, minute: number, isUnread: boolean): InboxEntry {
	return {
		id,
		conversationID: 'channel-1',
		reason: 'channel',
		isUnread,
		sender: { id: 'sample-person', name: '이샘플' },
		text: '확인 부탁드려요',
		attachmentKinds: [],
		sentAt: `2026-10-06T02:${String(minute).padStart(2, '0')}:00Z`
	};
}

const asked: InboxPageRequest[] = [];
const answers: (() => Promise<{ entries: InboxEntry[]; hasMoreBefore: boolean }>)[] = [
	async () => ({ entries: [entry('newest-read', 59, false), entry('newest-unread', 58, true)], hasMoreBefore: true }),
	async () => ({ entries: [entry('newest-unread', 58, true)], hasMoreBefore: true }),
	async () => {
		throw new Error('the relay is busy');
	},
	async () => ({ entries: [entry('old-unread', 1, true)], hasMoreBefore: false })
];

mock.module('$lib/messenger/channel-over-bridge', () => ({
	bridgeInbox: async (page: InboxPageRequest = {}) => {
		asked.push({ ...page, excludeConversationIDs: undefined });
		const answer = answers.shift();
		if (!answer) throw new Error('the fixture ran out of inbox answers');
		return answer();
	}
}));
const { MessengerInboxState } = await import('../../../src/routes/messenger/messenger-inbox-state.svelte');

const inbox = new MessengerInboxState();
await inbox.load();
inbox.showOnly('unread');
await Promise.resolve();
await new Promise((resolve) => setTimeout(resolve, 0));
const unreadFirstPage = inbox.shownFeed.entries.map((shown) => shown.id);
await inbox.loadOlder();
const afterFailure = { hasOlderFailed: inbox.shownFeed.hasOlderFailed, hasMoreBefore: inbox.shownFeed.hasMoreBefore };
await inbox.loadOlder();

console.log(
	JSON.stringify({
		asked,
		everything: inbox.entries.map((shown) => shown.id),
		unreadFirstPage,
		afterFailure,
		afterRetry: {
			unread: inbox.shownFeed.entries.map((shown) => shown.id),
			hasOlderFailed: inbox.shownFeed.hasOlderFailed,
			hasMoreBefore: inbox.shownFeed.hasMoreBefore
		}
	})
);
