import { describe, expect, test } from 'bun:test';
import {
	choiceFooterOf,
	pressedChoicesStillAwaited,
	textWithoutOptionLines,
	type ChoiceCard,
	type ChoiceFooter
} from '../../../src/lib/components/channel/choice-card';
import { agentReplyTimeoutMs } from '../../../src/lib/components/channel/agent-working';
import type { ChannelInteraction } from '../../../src/lib/components/channel/channel-api';

const reader = 'member:reader';
const approvalLabels = { approve: '승인', reject: '거절' };
const pressedNow = (key: string) => ({ key, pressedAt: 0 });

function question(fields: Partial<ChannelInteraction> = {}): ChannelInteraction {
	return {
		interactionID: 'interaction-1',
		kind: 'choice',
		targetID: reader,
		targetName: '이샘플',
		options: [
			{ key: 'morning', label: '오전 10시', isRecommended: true },
			{ key: 'afternoon', label: '오후 3시', isRecommended: false }
		],
		...fields
	};
}

const approval = question({
	kind: 'approval',
	options: [
		{ key: 'approve', label: '', isRecommended: false },
		{ key: 'reject', label: '', isRecommended: false }
	]
});

function footerFor(interaction: ChannelInteraction, readerID = reader, pressed?: { key: string; pressedAt: number }) {
	return choiceFooterOf(interaction, readerID, pressed, approvalLabels);
}

function openCard(footer: ChoiceFooter | undefined): ChoiceCard {
	if (footer?.kind !== 'choosing') throw new Error('expected the question to be open to the reader');
	return footer.card;
}

function answerIn(footer: ChoiceFooter | undefined) {
	if (footer?.kind !== 'answered') throw new Error('expected the question to show its answer');
	return { key: footer.option.key, answeredBy: footer.answeredBy };
}

const options = question().options;

describe('the option lines a question carries in its body', () => {
	test('are hidden with the blank line before them when they close the body exactly', () => {
		const body = '회의 시간을 정해야 해요.\n\n언제가 좋을까요?\n\n1. 오전 10시\n2. 오후 3시';

		expect(textWithoutOptionLines(body, options)).toBe('회의 시간을 정해야 해요.\n\n언제가 좋을까요?');
	});

	test('stay when one line differs from its option', () => {
		const body = '언제가 좋을까요?\n\n1. 오전 10시\n2. 오후 4시';

		expect(textWithoutOptionLines(body, options)).toBe(body);
	});

	test('stay when they are out of order', () => {
		const body = '언제가 좋을까요?\n\n1. 오후 3시\n2. 오전 10시';

		expect(textWithoutOptionLines(body, options)).toBe(body);
	});

	test('stay when something follows them', () => {
		const body = '언제가 좋을까요?\n\n1. 오전 10시\n2. 오후 3시\n\n답 주세요.';

		expect(textWithoutOptionLines(body, options)).toBe(body);
	});

	test('leave nothing when the body was only the options', () => {
		expect(textWithoutOptionLines('1. 오전 10시\n2. 오후 3시', options)).toBe('');
	});

	test('are only the labelled options, so an approval without labels hides nothing', () => {
		const body = '견적서를 보낼까요?\n\n1. 승인\n2. 거절';

		expect(textWithoutOptionLines(body, approval.options)).toBe(body);
	});
});

describe('a choice card', () => {
	test('lets the person asked press any option, and marks the recommended one', () => {
		const card = openCard(footerFor(question()));

		expect(card.options.map(({ key, position, isRecommended }) => ({ key, position, isRecommended }))).toEqual([
			{ key: 'morning', position: 1, isRecommended: true },
			{ key: 'afternoon', position: 2, isRecommended: false }
		]);
	});

	test('tells anyone else in the conversation whom it asks, with no options to press', () => {
		expect(footerFor(question({ targetID: 'member:someone-else', targetName: '박예시' }))).toEqual({ kind: 'askedOf', askedName: '박예시' });
	});

	test('still says it asks someone when the conversation does not name them', () => {
		expect(footerFor(question({ targetID: 'member:stranger', targetName: '' }))).toEqual({ kind: 'askedOf', askedName: '' });
	});

	test('says nothing when it names nobody, since only the person asked is heard', () => {
		expect(footerFor(question({ targetID: '', targetName: '' }))).toBeUndefined();
	});

	test('shows the option the reader just pressed in place of the options', () => {
		expect(answerIn(footerFor(question(), reader, pressedNow('afternoon')))).toEqual({ key: 'afternoon', answeredBy: '' });
	});

	test('shows everyone the recorded answer, naming who gave it to anyone but them', () => {
		const answered = question({ targetID: 'member:someone-else', targetName: '박예시', resolution: { key: 'morning' } });

		expect(answerIn(footerFor(answered))).toEqual({ key: 'morning', answeredBy: '박예시' });
		expect(answerIn(footerFor(answered, 'member:someone-else'))).toEqual({ key: 'morning', answeredBy: '' });
	});

	test('shows nothing once the record says it ended without an answer it can name', () => {
		expect(footerFor(question({ resolution: {} }))).toBeUndefined();
		expect(footerFor(question({ resolution: { key: 'gone' } }))).toBeUndefined();
	});

	test('names an approval’s options in the reader’s language and lays them side by side, the refusal declining', () => {
		const card = openCard(footerFor(approval));

		expect(card.layout).toBe('pair');
		expect(card.options.map(({ key, label, isDeclining }) => ({ key, label, isDeclining }))).toEqual([
			{ key: 'approve', label: '승인', isDeclining: false },
			{ key: 'reject', label: '거절', isDeclining: true }
		]);
		expect(openCard(footerFor(question())).layout).toBe('list');
	});

	test('does not draw an option with neither a label nor a key it can name', () => {
		const card = openCard(footerFor(question({ options: [{ key: 'unknown', label: '', isRecommended: false }, ...options] })));

		expect(card.options.map(({ key, position }) => ({ key, position }))).toEqual([
			{ key: 'morning', position: 1 },
			{ key: 'afternoon', position: 2 }
		]);
	});
});

describe('an option pressed on this screen', () => {
	test('is held while the agent may still be answering and let go when it is no longer expected to', () => {
		const pressed = new Map([['interaction-1', { key: 'morning', pressedAt: 1_000 }]]);

		expect([...pressedChoicesStillAwaited(pressed, 1_000 + agentReplyTimeoutMs - 1).keys()]).toEqual(['interaction-1']);
		expect([...pressedChoicesStillAwaited(pressed, 1_000 + agentReplyTimeoutMs).keys()]).toEqual([]);
	});

	test('stays the very same record while nothing has expired, so a screen reading it is not woken again', () => {
		const pressed = new Map([['interaction-1', { key: 'morning', pressedAt: 1_000 }]]);

		expect(pressedChoicesStillAwaited(pressed, 1_001)).toBe(pressed);
	});
});
