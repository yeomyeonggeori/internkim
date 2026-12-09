import { describe, expect, test } from 'bun:test';
import type { InboxEntry } from '../../../src/lib/messenger/channel-over-bridge';
import { appendOlderInbox } from '../../../src/lib/messenger/inbox-cache';

function entry(
	id: string,
	sentAt: string,
	overrides: Partial<Pick<InboxEntry, 'reason' | 'threadRootId'>> = {}
): InboxEntry {
	return {
		id,
		conversationID: 'channel-1',
		reason: overrides.reason ?? 'mention',
		threadRootId: overrides.threadRootId,
		isUnread: true,
		sender: { id: 'person-a', name: '이샘플' },
		text: id,
		attachmentKinds: [],
		sentAt
	};
}

describe('an inbox scrolled to its older entries', () => {
	test('puts the older page below what it shows and shows the entry on the page boundary once', () => {
		const shown = [entry('second', '2026-10-12T05:02:00.000Z'), entry('first', '2026-10-12T05:01:00.000Z')];

		const appended = appendOlderInbox(shown, [entry('first', '2026-10-12T05:01:00.000Z'), entry('zeroth', '2026-10-12T05:00:00.000Z')]);

		expect(appended.map((each) => each.id)).toEqual(['second', 'first', 'zeroth']);
	});

	test('keeps one thread_reply row per thread across older pages while keeping mentions and other threads', () => {
		const shown = [
			entry('reply-latest', '2026-10-12T05:05:00.000Z', { reason: 'thread_reply', threadRootId: 'root-1' })
		];

		const appended = appendOlderInbox(shown, [
			entry('reply-earlier', '2026-10-12T05:03:00.000Z', { reason: 'thread_reply', threadRootId: 'root-1' }),
			entry('mention-in-same-thread', '2026-10-12T05:02:00.000Z', { reason: 'mention', threadRootId: 'root-1' }),
			entry('other-thread-reply', '2026-10-12T05:01:00.000Z', { reason: 'thread_reply', threadRootId: 'root-2' })
		]);

		expect(appended.map((each) => each.id)).toEqual([
			'reply-latest',
			'mention-in-same-thread',
			'other-thread-reply'
		]);
	});
});
