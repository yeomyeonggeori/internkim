import { describe, expect, test } from 'bun:test';
import type { ChannelSummary } from '../../../src/lib/components/channel/channel-api';
import { heardInboxEntries, messengerUnreadCount, messengerUnreadTotal } from '../../../src/lib/messenger/unread-total';

const exactly = (value: number) => ({ status: 'exact' as const, value });
const direct = (id: string, unread: number, more: Partial<ChannelSummary> = {}): ChannelSummary => ({ id, name: id, kind: 'dm', unread: exactly(unread), ...more });
const channel = (id: string, unread: number): ChannelSummary => ({ id, name: id, kind: 'group', unread: exactly(unread) });
const mention = (conversationID: string, isUnread = true, threadRootId?: string) => ({ conversationID, isUnread, threadRootId });
const nobodyMuted = new Set<string>();

describe('what the rail and inbox count as unread in the messenger', () => {
	test('sums unread messages across direct messages and channels without double-counting mentions or root posts inside them', () => {
		const total = messengerUnreadTotal(
			[direct('dm-1', 2), direct('dm-2', 1), channel('channel-1', 7)],
			[mention('channel-1'), mention('dm-1'), mention('dm-1')],
			nobodyMuted
		);
		expect(total).toBe(10);
	});

	test('adds unread thread replies alongside unread channel root messages without double-counting', () => {
		const count = messengerUnreadCount(
			[channel('channel-1', 3)],
			[mention('channel-1'), mention('channel-1'), mention('channel-1', true, 'root-1')],
			nobodyMuted
		);
		expect(count).toEqual({ status: 'exact', value: 4 });
	});

	test('nothing unread leaves zero', () => {
		const total = messengerUnreadTotal([direct('dm-1', 0), channel('channel-1', 0)], [mention('channel-1', false)], nobodyMuted);
		expect(total).toBe(0);
	});

	test('a mention inside a direct message is not counted twice', () => {
		const total = messengerUnreadTotal([direct('dm-1', 1)], [mention('dm-1')], nobodyMuted);
		expect(total).toBe(1);
	});

	test('an unread inbox mention or thread reply still counts when its conversation reports zero', () => {
		const total = messengerUnreadTotal([channel('channel-1', 0)], [mention('channel-1'), mention('channel-1', true, 'root-1')], nobodyMuted);
		expect(total).toBe(2);
	});

	test('a muted conversation adds nothing and its entries leave the heard inbox list', () => {
		const muted = new Set(['dm-1', 'channel-1']);
		const entries = [mention('channel-1'), mention('channel-1', true, 'root-1'), mention('channel-2')];
		const total = messengerUnreadTotal([direct('dm-1', 5), channel('channel-1', 3), channel('channel-2', 1)], entries, muted);
		expect(total).toBe(1);
		expect(heardInboxEntries(entries, muted)).toEqual([mention('channel-2')]);
	});

	test('a hidden direct message and an unknown count add nothing', () => {
		const conversations = [direct('dm-hidden', 4, { isHidden: true }), direct('dm-unknown', 0, { unread: { status: 'unknown' } })];
		expect(messengerUnreadTotal(conversations, [mention('dm-hidden')], nobodyMuted)).toBe(0);
	});

	test('a lower bound keeps its at_least status and counts as at least that many', () => {
		const conversations = [direct('dm-1', 0, { unread: { status: 'at_least', value: 20 } })];
		expect(messengerUnreadCount(conversations, [], nobodyMuted)).toEqual({ status: 'at_least', value: 20 });
		expect(messengerUnreadTotal(conversations, [], nobodyMuted)).toBe(20);
	});
});
