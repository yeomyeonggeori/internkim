import { describe, expect, test } from 'bun:test';
import {
	channelMessageCacheGeneration,
	clearChannelMessageCache,
	getCachedHistoryStart,
	getCachedMessages,
	getCachedReadAt,
	getCachedReaderID,
	setCachedMessages,
	setCachedReaderID
} from '../../../src/lib/components/channel/channel-message-cache';

describe('the cache a reopened channel draws from', () => {
	test('remembers who is reading, so a redraw knows which side is theirs', () => {
		setCachedReaderID('member:m1');
		expect(getCachedReaderID()).toBe('member:m1');
	});

	test('hands back the messages it was given for that channel', () => {
		const messages = [
			{ id: 'p1', sender: { id: 'member:m1', name: '이샘플' }, text: '안녕', sentAt: '2026-08-05T10:00:00Z' }
		];
		setCachedMessages('c1', messages);
		expect(getCachedMessages('c1')).toEqual(messages);
	});

	test('keeps the moment the messages were read, and a later write without one leaves it', () => {
		const first = { id: 'p1', sender: { id: 'member:m1', name: '이샘플' }, text: '안녕', sentAt: '2026-08-05T10:00:00Z' };
		const arrived = { ...first, id: 'p2', text: '또 왔어요', sentAt: '2026-08-05T10:01:00Z' };
		setCachedMessages('c2', [first], { readAt: '2026-08-05T10:00:30Z' });
		setCachedMessages('c2', [first, arrived]);
		expect(getCachedReadAt('c2')).toBe('2026-08-05T10:00:30Z');
		expect(getCachedMessages('c2')).toEqual([first, arrived]);
	});

	test('keeps whether older history exists, and asks for it when that was never recorded', () => {
		const oldest = { id: 'p1', sender: { id: 'member:m1', name: '이샘플' }, text: '안녕', sentAt: '2026-08-05T10:00:00Z' };
		setCachedMessages('whole-channel', [oldest], { hasMoreBefore: false });
		setCachedMessages('whole-channel', [oldest, { ...oldest, id: 'p2' }]);
		expect(getCachedHistoryStart('whole-channel')).toEqual({ hasMoreBefore: false, historyCursor: 'p1' });
		setCachedMessages('unrecorded-channel', [oldest]);
		expect(getCachedHistoryStart('unrecorded-channel')).toEqual({ hasMoreBefore: true, historyCursor: 'p1' });
		expect(getCachedHistoryStart('never-opened')).toEqual({ hasMoreBefore: false, historyCursor: '' });
	});

	test('forgets both messages and reader when the account signs out', () => {
		const previousGeneration = channelMessageCacheGeneration();
		setCachedReaderID('member:old');
		setCachedMessages('old-channel', []);
		clearChannelMessageCache();
		expect(channelMessageCacheGeneration()).toBe(previousGeneration + 1);
		expect(getCachedReaderID()).toBe('');
		expect(getCachedMessages('old-channel')).toBeUndefined();
	});

	test('a channel nobody has opened has nothing cached', () => {
		expect(getCachedMessages('never-opened')).toBe(undefined);
		expect(getCachedMessages(undefined)).toBe(undefined);
	});
});
