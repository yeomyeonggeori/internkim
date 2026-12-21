import { mock } from 'bun:test';
import type { InboxEntry } from '../../../src/lib/messenger/channel-over-bridge';

const passThrough = <Value>(value: Value): Value => value;
Reflect.set(globalThis, '$state', Object.assign(passThrough, { raw: passThrough }));
Reflect.set(globalThis, '$derived', passThrough);

function entry(isUnread: boolean): InboxEntry {
	return {
		id: 'message-1',
		conversationID: 'channel-1',
		reason: 'channel',
		isUnread,
		sender: { id: 'sample-person', name: '이샘플' },
		text: '확인 부탁드려요',
		attachmentKinds: [],
		sentAt: '2026-12-21T02:00:00Z'
	};
}

let answerStaleRefresh = () => {};
const answers: (() => Promise<{ entries: InboxEntry[]; hasMoreBefore: boolean }>)[] = [
	async () => ({ entries: [entry(true)], hasMoreBefore: false }),
	() => new Promise((resolve) => (answerStaleRefresh = () => resolve({ entries: [entry(true)], hasMoreBefore: false }))),
	async () => ({ entries: [entry(false)], hasMoreBefore: false })
];
let askedInboxes = 0;
const writtenReads: unknown[] = [];

mock.module('$lib/messenger/channel-over-bridge', () => ({
	bridgeInbox: async () => {
		askedInboxes += 1;
		const answer = answers.shift();
		if (!answer) throw new Error('the fixture ran out of inbox answers');
		return answer();
	}
}));
const hostBridge = await import('../../../src/lib/host-bridge');
mock.module('$lib/host-bridge', () => ({
	...hostBridge,
	callCompanyApp: async (request: { capability: string; body?: unknown }) => {
		writtenReads.push(request);
		return { status: 200, body: {} };
	}
}));
const { MessengerInboxState } = await import('../../../src/routes/messenger/messenger-inbox-state.svelte');

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const inbox = new MessengerInboxState();
await inbox.load();
const refreshing = inbox.refresh();
await settle();
const [shown] = inbox.entries;
if (!shown) throw new Error('the inbox showed nothing to read');
await inbox.markRead(shown);
answerStaleRefresh();
await refreshing;
const afterStaleAnswer = inbox.entries.map((item) => item.isUnread);
await settle();
await settle();

console.log(
	JSON.stringify({
		writtenReads: writtenReads.length,
		afterStaleAnswer,
		askedInboxes,
		afterAskingAgain: inbox.entries.map((item) => item.isUnread)
	})
);
