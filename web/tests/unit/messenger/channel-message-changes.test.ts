import { describe, expect, test } from 'bun:test';
import type { ChannelMessage } from '../../../src/lib/components/channel/channel-api';
import { withMessagesChanged, withMessagesReplaced } from '../../../src/lib/components/channel/channel-message-changes';

const message = (id: string, minute: number, text = id): ChannelMessage => ({
	id,
	sender: { id: 'sample-person', name: '이샘플' },
	text,
	sentAt: new Date(Date.UTC(2026, 9, 6, 2, minute)).toISOString()
});
const idsOf = (messages: ChannelMessage[]) => messages.map((shown) => shown.id);

describe('a conversation that takes only what changed since it was last read', () => {
	const shown = [message('first', 1), message('second', 2), message('third', 3)];

	test('takes an edited message in its place', () => {
		const changed = withMessagesChanged(shown, [message('second', 2, 'edited')], []);
		expect(changed.map((kept) => kept.text)).toEqual(['first', 'edited', 'third']);
	});

	test('adds a newer message after the ones it holds', () => {
		expect(idsOf(withMessagesChanged(shown, [message('fourth', 4)], []))).toEqual(['first', 'second', 'third', 'fourth']);
	});

	test('drops a withdrawn message', () => {
		expect(idsOf(withMessagesChanged(shown, [], ['second']))).toEqual(['first', 'third']);
	});

	test('leaves out a changed message older than any it shows, rather than opening a gap', () => {
		expect(idsOf(withMessagesChanged(shown, [message('long-ago', 0)], []))).toEqual(['first', 'second', 'third']);
	});

	test('history already paged in only takes edits and withdrawals', () => {
		const replaced = withMessagesReplaced(shown, [message('second', 2, 'edited'), message('fourth', 4)], ['first']);
		expect(replaced.map((kept) => kept.text)).toEqual(['edited', 'third']);
	});
});
