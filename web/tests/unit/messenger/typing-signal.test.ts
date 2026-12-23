import { describe, expect, test } from 'bun:test';
import {
	activityLabel,
	isTimeToAnnounceTyping,
	typersAfterSignal,
	typersAfterStop,
	typersIn,
	typersStillTyping,
	typingLabel
} from '$lib/messenger/typing-signal';
import { channelText } from '$lib/i18n/channel-text';

const heardAt = Date.parse('2026-09-28T01:00:00Z');

describe('typersAfterSignal', () => {
	test('a person who keeps typing is one typer, heard at the latest signal', () => {
		const once = typersAfterSignal([], 'person-1', heardAt);
		const twice = typersAfterSignal(once, 'person-1', heardAt + 3_000);

		expect(twice).toEqual([{ externalID: 'person-1', heardAt: heardAt + 3_000 }]);
	});

	test('several people typing at once are kept in the order they started', () => {
		const typers = typersAfterSignal(typersAfterSignal([], 'person-1', heardAt), 'person-2', heardAt + 500);

		expect(typers.map((typer) => typer.externalID)).toEqual(['person-1', 'person-2']);
	});
});

describe('typing inside a thread', () => {
	test('a person typing in a thread and in the conversation is a separate typer in each', () => {
		const inConversation = typersAfterSignal([], 'person-1', heardAt);
		const inBoth = typersAfterSignal(inConversation, 'person-1', heardAt + 500, 'root-1');
		const again = typersAfterSignal(inBoth, 'person-1', heardAt + 3_000, 'root-1');

		expect(typersIn(again)).toEqual([{ externalID: 'person-1', heardAt }]);
		expect(typersIn(again, 'root-1')).toEqual([{ externalID: 'person-1', threadRootID: 'root-1', heardAt: heardAt + 3_000 }]);
	});

	test('someone who stops typing in a thread leaves only that thread', () => {
		const inBoth = typersAfterSignal(typersAfterSignal([], 'person-1', heardAt), 'person-1', heardAt, 'root-1');

		expect(typersAfterStop(inBoth, 'person-1', 'root-1')).toEqual([{ externalID: 'person-1', heardAt }]);
	});

	test('someone typing in one thread is not shown in another thread or in the conversation', () => {
		const typers = typersAfterSignal([], 'person-1', heardAt, 'root-1');

		expect(typersIn(typers, 'root-2')).toEqual([]);
		expect(typersIn(typers)).toEqual([]);
	});
});

describe('typersStillTyping', () => {
	const typers = [{ externalID: 'person-1', heardAt }];

	test('a typer is shown until eight seconds pass with no new signal', () => {
		expect(typersStillTyping(typers, [], heardAt + 7_999)).toEqual(typers);
		expect(typersStillTyping(typers, [], heardAt + 8_000)).toEqual([]);
	});

	test('a typer whose message arrived is no longer typing', () => {
		const sent = [{ senderExternalID: 'person-1', sentAt: '2026-09-28T01:00:01Z' }];

		expect(typersStillTyping(typers, sent, heardAt + 1_500)).toEqual([]);
	});

	test('a message stamped in the second before the signal still ends it', () => {
		const sent = [{ senderExternalID: 'person-1', sentAt: '2026-09-28T00:59:59Z' }];

		expect(typersStillTyping(typers, sent, heardAt + 500)).toEqual([]);
	});

	test('an older message, or someone else\'s, does not end it', () => {
		const sent = [
			{ senderExternalID: 'person-1', sentAt: '2026-09-28T00:59:00Z' },
			{ senderExternalID: 'person-2', sentAt: '2026-09-28T01:00:01Z' }
		];

		expect(typersStillTyping(typers, sent, heardAt + 1_500)).toEqual(typers);
	});
});

describe('isTimeToAnnounceTyping', () => {
	test('typing is announced at once, then at most every three seconds', () => {
		expect(isTimeToAnnounceTyping(null, heardAt)).toBe(true);
		expect(isTimeToAnnounceTyping(heardAt, heardAt + 2_999)).toBe(false);
		expect(isTimeToAnnounceTyping(heardAt, heardAt + 3_000)).toBe(true);
	});
});

const person = (name: string) => ({ name, isAgent: false });
const theAgent = { name: '김인턴', isAgent: true };

describe('typingLabel', () => {
	test('names the one person typing, in a direct conversation as in a channel', () => {
		expect(typingLabel([person('박예시')], channelText.ko)).toBe('박예시님이 입력 중이에요');
	});

	test('names the agent the way its working label does', () => {
		expect(typingLabel([theAgent], channelText.ko)).toBe('김인턴이 입력 중이에요');
		expect(typingLabel([theAgent], channelText.en)).toBe('internkim is typing…');
	});

	test('names up to two people and counts the rest', () => {
		expect(typingLabel([person('박예시'), person('최견본')], channelText.ko)).toBe('박예시, 최견본님이 입력 중이에요');
		expect(typingLabel([person('박예시'), person('최견본'), person('이샘플')], channelText.ko)).toBe(
			'박예시, 최견본 외 1명이 입력 중이에요'
		);
	});

	test('reads the same in English', () => {
		expect(typingLabel([person('박예시'), person('최견본')], channelText.en)).toBe('박예시 and 최견본 are typing…');
		expect(typingLabel([person('박예시'), person('최견본'), person('이샘플')], channelText.en)).toBe(
			'박예시, 최견본 and 1 more are typing…'
		);
	});

	test('leaves out a typer it cannot name, and says typing when it can name nobody', () => {
		expect(typingLabel([person(''), person('최견본')], channelText.ko)).toBe('최견본님이 입력 중이에요');
		expect(typingLabel([person('')], channelText.ko)).toBe('입력 중이에요');
	});

	test('nobody typing is no label', () => {
		expect(typingLabel([], channelText.ko)).toBe('');
	});
});

describe('activityLabel', () => {
	test('shows who is typing ahead of the agent working', () => {
		expect(activityLabel({ typists: [person('박예시')], isAgentWorking: true }, channelText.ko)).toBe(
			'박예시님이 입력 중이에요'
		);
	});

	test('falls back to the agent working when nobody is typing', () => {
		expect(activityLabel({ typists: [], isAgentWorking: true }, channelText.ko)).toBe('김인턴이 작업 중이에요');
	});

	test('nothing happening is no label', () => {
		expect(activityLabel({ typists: [], isAgentWorking: false }, channelText.ko)).toBe('');
	});
});
