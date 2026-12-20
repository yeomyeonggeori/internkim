import { describe, expect, test } from 'bun:test';
import type { ChannelSummary } from '../../../src/lib/components/channel/channel-api';
import type { InboxEntry } from '../../../src/lib/messenger/channel-over-bridge';
import { OwnReads } from '../../../src/lib/messenger/own-reads';

const unread = (value: number) => ({ status: 'exact' as const, value });

function conversation(id: string, unreadCount: number): ChannelSummary {
	return { id, name: id, kind: 'group', unread: unread(unreadCount) };
}

function entry(id: string, isUnread: boolean, threadRootId?: string): InboxEntry {
	return {
		id,
		conversationID: 'channel-1',
		threadRootId,
		reason: 'channel',
		isUnread,
		sender: { id: 'sample-person', name: '이샘플' },
		text: '확인 부탁드려요',
		attachmentKinds: [],
		sentAt: '2026-12-21T02:00:00Z'
	};
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
	let resolve = () => {};
	const promise = new Promise<void>((settle) => (resolve = settle));
	return { promise, resolve };
}

describe('a read this device wrote', () => {
	test('outlasts an answer asked before the read settled, and says which conversation to ask again', async () => {
		const reads = new OwnReads();
		const askedAt = reads.ask();
		await reads.record({ conversationID: 'channel-1' }, async () => {});
		const kept = reads.keepInConversations([conversation('channel-1', 0)], [conversation('channel-1', 2), conversation('channel-2', 3)], askedAt);
		expect(kept.items.map((item) => item.unread)).toEqual([unread(0), unread(3)]);
		expect(kept.held).toEqual([{ conversationID: 'channel-1' }]);
	});

	test('gives way to an answer asked after the read settled', async () => {
		const reads = new OwnReads();
		await reads.record({ conversationID: 'channel-1' }, async () => {});
		const kept = reads.keepInConversations([conversation('channel-1', 0)], [conversation('channel-1', 1)], reads.ask());
		expect(kept.items[0]?.unread).toEqual(unread(1));
		expect(kept.held).toEqual([]);
	});

	test('outlasts every answer while it is still being written, and is settled once the write ends', async () => {
		const reads = new OwnReads();
		const write = deferred();
		const recording = reads.record({ conversationID: 'channel-1' }, () => write.promise);
		const askedDuringWrite = reads.ask();
		expect(reads.keepInConversations([conversation('channel-1', 0)], [conversation('channel-1', 1)], askedDuringWrite).held).toHaveLength(1);
		let isSettled = false;
		const settling = reads.settled([{ conversationID: 'channel-1' }]).then(() => (isSettled = true));
		await Promise.resolve();
		expect(isSettled).toBe(false);
		write.resolve();
		await Promise.all([recording, settling]);
		expect(isSettled).toBe(true);
	});

	test('keeps read in the inbox only what this device showed as read, in the thread it read', async () => {
		const reads = new OwnReads();
		const askedAt = reads.ask();
		await reads.record({ conversationID: 'channel-1', threadRootID: 'root-1' }, async () => {});
		const kept = reads.keepInInbox(
			[entry('reply-read', false, 'root-1'), entry('root-message', false)],
			[entry('reply-read', true, 'root-1'), entry('reply-new', true, 'root-1'), entry('root-message', true)],
			askedAt
		);
		expect(kept.items.map((item) => [item.id, item.isUnread])).toEqual([
			['reply-read', false],
			['reply-new', true],
			['root-message', true]
		]);
		expect(kept.held).toEqual([{ conversationID: 'channel-1', threadRootID: 'root-1' }]);
	});
});
