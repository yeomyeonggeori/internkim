import { describe, expect, test } from 'bun:test';
import { firstLinkIn, textWithoutClosingLink } from '../../../src/lib/components/channel/channel-link';

describe('firstLinkIn', () => {
	test('finds the link somebody pasted', () => {
		expect(firstLinkIn('이거 봐 https://example.com/article 재밌음')).toBe('https://example.com/article');
	});

	test('takes only the first of several', () => {
		expect(firstLinkIn('https://one.example https://two.example')).toBe('https://one.example');
	});

	test('leaves the sentence punctuation behind', () => {
		expect(firstLinkIn('읽어봐 https://example.com/글.')).toBe('https://example.com/글');
	});

	test('an address shown as code is not a link to preview', () => {
		expect(firstLinkIn('설치할까요?\n\n<details>\n\n```\nserver calendar at https://calendar.example.com/mcp\n```\n\n</details>')).toBe('');
		expect(firstLinkIn('`https://example.com/code` 말고 https://example.com/page')).toBe('https://example.com/page');
	});

	test('a message without a link has none', () => {
		expect(firstLinkIn('그냥 안녕')).toBe('');
		expect(firstLinkIn('ftp://example.com/file')).toBe('');
	});
});

describe('textWithoutClosingLink', () => {
	const shownBesideItsCard = (text: string) => textWithoutClosingLink(text, firstLinkIn(text));

	test('drops the address standing alone on the last line', () => {
		expect(shownBesideItsCard('아래 링크에서 연결해 주세요.\n\nhttps://example.com/handoff/1?from=chat&step=2')).toBe('아래 링크에서 연결해 주세요.');
		expect(shownBesideItsCard('이거 봐\nhttps://example.com/article\n')).toBe('이거 봐');
		expect(shownBesideItsCard('https://example.com/article')).toBe('');
	});

	test('keeps an address the sentence is written around', () => {
		const inside = '이거 봐 https://example.com/article';
		expect(shownBesideItsCard(inside)).toBe(inside);
		const named = '이거 봐\n[기사](https://example.com/article)';
		expect(shownBesideItsCard(named)).toBe(named);
	});

	test('keeps a last address the card does not show', () => {
		const two = 'https://one.example\nhttps://two.example';
		expect(shownBesideItsCard(two)).toBe(two);
	});
});
