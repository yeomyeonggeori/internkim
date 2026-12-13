import { describe, expect, test } from 'bun:test';
import { createReadMarker, readThroughTarget } from '../../../src/lib/messenger/conversation-read-marker';

describe('readThroughTarget channel-switch guard', () => {
	test('refuses to report read-through when loaded messages belong to another channel', () => {
		expect(
			readThroughTarget({
				activeChannelID: 'ch-b',
				messagesChannelID: 'ch-a',
				isPageVisible: true,
				isSuppressed: false,
				isAwayFromLatest: false,
				latestMessageID: 'msg-from-a'
			})
		).toBeNull();

		expect(
			readThroughTarget({
				activeChannelID: 'ch-b',
				messagesChannelID: undefined,
				isPageVisible: true,
				isSuppressed: false,
				isAwayFromLatest: false,
				latestMessageID: 'msg-from-a'
			})
		).toBeNull();
	});

	test('refuses to report thread read-through when open thread belongs to another channel', () => {
		expect(
			readThroughTarget({
				activeChannelID: 'ch-b',
				messagesChannelID: 'ch-b',
				isPageVisible: true,
				isSuppressed: false,
				isAwayFromLatest: false,
				latestMessageID: 'reply-from-a',
				threadChannelID: 'ch-a',
				threadRootID: 'root-from-a'
			})
		).toBeNull();
	});

	test('reports conversation and thread read-through when active channel matches loaded messages and thread', () => {
		expect(
			readThroughTarget({
				activeChannelID: 'ch-b',
				messagesChannelID: 'ch-b',
				isPageVisible: true,
				isSuppressed: false,
				isAwayFromLatest: false,
				latestMessageID: 'msg-b-9'
			})
		).toEqual({ messageID: 'msg-b-9' });

		expect(
			readThroughTarget({
				activeChannelID: 'ch-b',
				messagesChannelID: 'ch-b',
				isPageVisible: true,
				isSuppressed: false,
				isAwayFromLatest: false,
				latestMessageID: 'reply-b-3',
				threadChannelID: 'ch-b',
				threadRootID: 'root-b-1'
			})
		).toEqual({ messageID: 'reply-b-3', threadRootID: 'root-b-1' });
	});

	test('suppresses read-through when hidden, away from latest, or suppressed behind focus thread', () => {
		expect(
			readThroughTarget({
				activeChannelID: 'ch-b',
				messagesChannelID: 'ch-b',
				isPageVisible: false,
				isSuppressed: false,
				isAwayFromLatest: false,
				latestMessageID: 'msg-b-9'
			})
		).toBeNull();

		expect(
			readThroughTarget({
				activeChannelID: 'ch-b',
				messagesChannelID: 'ch-b',
				isPageVisible: true,
				isSuppressed: true,
				isAwayFromLatest: false,
				latestMessageID: 'msg-b-9'
			})
		).toBeNull();

		expect(
			readThroughTarget({
				activeChannelID: 'ch-b',
				messagesChannelID: 'ch-b',
				isPageVisible: true,
				isSuppressed: false,
				isAwayFromLatest: true,
				latestMessageID: 'msg-b-9'
			})
		).toBeNull();
	});
});

describe('createReadMarker', () => {
	test('deduplicates repeated marks per conversation and thread while rolling back on failure', async () => {
		const calls: Array<[string, string, string | undefined]> = [];
		let shouldFail = false;
		const { mark } = createReadMarker(async (conversationID, messageID, threadRootID) => {
			calls.push([conversationID, messageID, threadRootID]);
			if (shouldFail) throw new Error('network down');
		});

		expect(await mark('ch-a', 'msg-1')).toBe(true);
		expect(await mark('ch-a', 'msg-1')).toBe(false);
		expect(await mark('ch-a', 'reply-1', 'root-1')).toBe(true);
		expect(calls).toEqual([
			['ch-a', 'msg-1', undefined],
			['ch-a', 'reply-1', 'root-1']
		]);

		shouldFail = true;
		await expect(mark('ch-a', 'msg-2')).rejects.toThrow('network down');
		shouldFail = false;
		expect(await mark('ch-a', 'msg-2')).toBe(true);
	});

	test('marks the same message again once the conversation is unread again', async () => {
		const marked: string[] = [];
		const { mark, forget } = createReadMarker(async (conversationID, messageID) => {
			marked.push(`${conversationID} ${messageID}`);
		});

		await mark('ch-a', 'msg-1');
		await mark('ch-b', 'msg-2');
		forget('ch-a');

		expect(await mark('ch-a', 'msg-1')).toBe(true);
		expect(await mark('ch-b', 'msg-2')).toBe(false);
		expect(marked).toEqual(['ch-a msg-1', 'ch-b msg-2', 'ch-a msg-1']);
	});
});
