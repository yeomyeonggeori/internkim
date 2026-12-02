import { describe, expect, test } from 'bun:test';
import type { Event } from 'nostr-tools/pure';
import { matchFilters } from 'nostr-tools/filter';
import { buzzArrivalFilters } from '$lib/messenger/buzz-arrival-filters';
import { channelChangeOf } from '$lib/messenger/channel-change';

const member = 'b'.repeat(64);
const since = 100;

function relayEvent(kind: number, tags: string[][]): Event {
	return { id: 'e'.repeat(64), pubkey: 'a'.repeat(64), sig: 'f'.repeat(128), created_at: since, content: '', kind, tags };
}

describe('buzzArrivalFilters', () => {
	const filters = buzzArrivalFilters(member, ['channel-1'], since);

	test('hears a message and an archive in a channel the member is in', () => {
		expect(matchFilters(filters, relayEvent(9, [['h', 'channel-1']]))).toBe(true);
		expect(matchFilters(filters, relayEvent(9002, [['h', 'channel-1'], ['archived', 'true']]))).toBe(true);
		expect(matchFilters(filters, relayEvent(9002, [['h', 'channel-2'], ['archived', 'true']]))).toBe(false);
	});

	test('hears a restored channel through the notice sent to the member, though the channel has left the list', () => {
		const restored = relayEvent(44100, [['p', member], ['h', 'channel-archived']]);
		expect(matchFilters(filters, restored)).toBe(true);
		expect(channelChangeOf(restored)?.conversationID).toBe('channel-archived');
		expect(matchFilters(filters, relayEvent(44100, [['p', 'c'.repeat(64)], ['h', 'channel-archived']]))).toBe(false);
	});

	test('a member in no channel still hears the notices sent to them', () => {
		const alone = buzzArrivalFilters(member, [], since);
		expect(alone).toHaveLength(1);
		expect(matchFilters(alone, relayEvent(44100, [['p', member], ['h', 'channel-1']]))).toBe(true);
		expect(matchFilters(alone, relayEvent(9, [['h', 'channel-1']]))).toBe(false);
	});
});
