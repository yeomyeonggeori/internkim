import { mock } from 'bun:test';
import type { InboxEntry } from '../../../src/lib/messenger/channel-over-bridge';

const passThrough = <Value>(value: Value): Value => value;
Reflect.set(globalThis, '$state', Object.assign(passThrough, { raw: passThrough }));
Reflect.set(globalThis, '$derived', passThrough);

let isFailing = true;
mock.module('$lib/messenger/channel-over-bridge', () => ({
	bridgeInbox: async () => {
		if (isFailing) throw new Error('the inbox is broken');
		return { entries: [], hasMoreBefore: false };
	}
}));
const { MessengerInboxState } = await import('../../../src/routes/messenger/messenger-inbox-state.svelte');

const scope = { key: 'device', generation: 0 };
const entry: InboxEntry = {
	id: 'message-1',
	conversationID: 'channel-1',
	reason: 'mention',
	isUnread: true,
	sender: { id: 'sample-person', name: '이샘플' },
	text: '확인 부탁드려요',
	attachmentKinds: [],
	sentAt: '2026-10-06T02:00:00Z'
};

const remembersEntry = new MessengerInboxState();
remembersEntry.showCached(scope, [entry]);

const remembersEmpty = new MessengerInboxState();
remembersEmpty.showCached(scope, []);
const hasLoadedBeforeAnswer = remembersEmpty.hasLoaded;
await remembersEmpty.load();
const afterFailure = { hasLoaded: remembersEmpty.hasLoaded, hasFailed: remembersEmpty.hasFailed };
isFailing = false;
await remembersEmpty.load();

console.log(
	JSON.stringify({
		hasLoadedRememberedEntry: remembersEntry.hasLoaded,
		hasLoadedBeforeAnswer,
		afterFailure,
		afterAnswer: { hasLoaded: remembersEmpty.hasLoaded, hasFailed: remembersEmpty.hasFailed }
	})
);
