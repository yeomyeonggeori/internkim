import { describe, expect, test } from 'bun:test';
import type { Event } from 'nostr-tools/pure';
import { channelChangeOf, isChannelChange } from '$lib/messenger/channel-change';

function relayEvent(kind: number, tags: string[][]): Event {
	return { id: 'e'.repeat(64), pubkey: 'a'.repeat(64), sig: 'f'.repeat(128), created_at: 1, content: '', kind, tags };
}

describe('channelChangeOf', () => {
	test('reads an archived channel as a change to that channel', () => {
		const change = channelChangeOf(relayEvent(9002, [['h', 'channel-1'], ['archived', 'true']]));
		expect(change).toEqual({ kind: 'channel.changed', conversationID: 'channel-1' });
		expect(change && isChannelChange(change)).toBe(true);
	});

	test('reads the notice a restored channel sends its member, and the one for a member removed', () => {
		const member = 'b'.repeat(64);
		expect(channelChangeOf(relayEvent(44100, [['p', member], ['h', 'channel-1']]))?.conversationID).toBe('channel-1');
		expect(channelChangeOf(relayEvent(44101, [['p', member], ['h', 'channel-2']]))?.conversationID).toBe('channel-2');
	});

	test('leaves a message, and a change that names no channel, alone', () => {
		expect(channelChangeOf(relayEvent(9, [['h', 'channel-1']]))).toBeNull();
		expect(channelChangeOf(relayEvent(9002, [['archived', 'true']]))).toBeNull();
		expect(isChannelChange({ kind: 'message.arrived', conversationID: 'channel-1' })).toBe(false);
	});
});
