import { describe, expect, test } from 'bun:test';

import {
	MAIL_MESSAGE_IFRAME_SANDBOX,
	groupMailMessagesByDate,
	mailHTMLDocument,
	mailMessageFullDateLabel,
	mailMemberNamesByEmail,
	mailMessageKey,
	mailPersonName,
	mailAddressList,
	mailMessageTimeLabel,
	mailSenderAddress,
	mailSenderName
} from '../../../src/routes/mail/mail-message-utils';
import type { MailMessage } from '../../../src/routes/mail/mail-types';

const baseMessage: MailMessage = {
	uid: 1,
	mailbox: 'INBOX',
	subject: 'Subject',
	from: 'sender@example.com',
	date: '',
	preview: '',
	isRead: false
};

describe('mail message utils', () => {
	test('labels received time by today, yesterday, and older dates', () => {
		const now = new Date(2026, 6, 28, 15, 0, 0);

		expect(mailMessageTimeLabel(new Date(2026, 6, 28, 9, 5).toISOString(), '어제', now, 'en-US')).toBe('9:05 AM');
		expect(mailMessageTimeLabel(new Date(2026, 6, 27, 23, 59).toISOString(), '어제', now, 'en-US')).toBe('어제');
		expect(mailMessageTimeLabel(new Date(2026, 6, 26, 12, 0).toISOString(), '어제', now, 'en-US')).toBe('Jul 26');
		expect(mailMessageTimeLabel(new Date(2025, 11, 24, 12, 0).toISOString(), '어제', now, 'en-US')).toBe('Dec 24, 2025');
		expect(mailMessageTimeLabel('', '어제', now, 'en-US')).toBe('');
		expect(mailMessageTimeLabel('not-a-date', '어제', now, 'en-US')).toBe('');
	});

	test('writes older dates the way the reader language writes them', () => {
		const now = new Date(2026, 11, 11, 15, 0, 0);

		expect(mailMessageTimeLabel(new Date(2026, 11, 9, 12, 0).toISOString(), '어제', now, 'ko-KR')).toBe('12월 9일');
	});

	test('spells out the full received date with the weekday, and the year only when it differs', () => {
		const now = new Date(2026, 11, 11, 15, 0, 0);

		expect(mailMessageFullDateLabel(new Date(2026, 11, 11, 10, 42).toISOString(), now, 'ko-KR')).toBe('12월 11일 (금) 오전 10:42');
		expect(mailMessageFullDateLabel(new Date(2025, 0, 2, 9, 5).toISOString(), now, 'ko-KR')).toBe('2025년 1월 2일 목 오전 9:05');
		expect(mailMessageFullDateLabel('not-a-date', now, 'ko-KR')).toBe('');
	});

	test('groups messages under today, yesterday, the last seven days, then each month', () => {
		const now = new Date(2026, 11, 11, 15, 0, 0);
		const groupText = { today: '오늘', yesterday: '어제', lastSevenDays: '지난 7일', undated: '날짜 없음' };
		const messageOn = (uid: number, date: string) => ({ ...baseMessage, uid, date });
		const messages = [
			messageOn(1, new Date(2026, 11, 11, 9, 0).toISOString()),
			messageOn(2, new Date(2026, 11, 10, 22, 0).toISOString()),
			messageOn(3, new Date(2026, 11, 5, 8, 0).toISOString()),
			messageOn(4, new Date(2026, 10, 20, 8, 0).toISOString()),
			messageOn(5, new Date(2025, 10, 20, 8, 0).toISOString()),
			messageOn(6, '')
		];

		const groups = groupMailMessagesByDate(messages, groupText, now, 'ko-KR');

		expect(groups.map((group) => [group.label, group.messages.map((message) => message.uid)])).toEqual([
			['오늘', [1]],
			['어제', [2]],
			['지난 7일', [3]],
			['11월', [4]],
			['2025년 11월', [5]],
			['날짜 없음', [6]]
		]);
	});

	test('keeps one group per period even when search results arrive out of order', () => {
		const now = new Date(2026, 11, 11, 15, 0, 0);
		const groupText = { today: 'Today', yesterday: 'Yesterday', lastSevenDays: 'Last 7 days', undated: 'No date' };
		const messages = [
			{ ...baseMessage, uid: 1, date: new Date(2026, 11, 11, 9, 0).toISOString() },
			{ ...baseMessage, uid: 2, date: new Date(2026, 11, 10, 9, 0).toISOString() },
			{ ...baseMessage, uid: 3, date: new Date(2026, 11, 11, 8, 0).toISOString() }
		];

		const groups = groupMailMessagesByDate(messages, groupText, now, 'en-US');

		expect(groups.map((group) => group.messages.map((message) => message.uid))).toEqual([[1, 3], [2]]);
	});

	test('splits an address list without breaking a quoted name at its comma', () => {
		expect(mailAddressList(' a@example.com, ,b@example.com ')).toEqual(['a@example.com', 'b@example.com']);
		expect(mailAddressList('"Park, Yesi" <yesi@example.com>, b@example.com')).toEqual(['"Park, Yesi" <yesi@example.com>', 'b@example.com']);
		expect(mailAddressList('')).toEqual([]);
	});

	test('names a member of the company by their name, whatever the mail calls them', () => {
		const memberNames = mailMemberNamesByEmail({
			nameOfMember: new Map([['member-1', '이샘플']]),
			nameOfExternal: new Map(),
			memberOfExternal: new Map(),
			externalsOfMember: new Map(),
			memberOfEmail: new Map([['sample@example.com', 'member-1'], ['gone@example.com', 'member-2']]),
			pictureOfMember: new Map()
		});

		expect(mailPersonName('Sample Lee <Sample@Example.com>', memberNames)).toBe('이샘플');
		expect(mailPersonName('sample@example.com', memberNames)).toBe('이샘플');
		expect(mailPersonName('Outside <outside@example.com>', memberNames)).toBe('Outside');
		expect(mailPersonName('gone@example.com', memberNames)).toBe('gone@example.com');
		expect(mailAddressList('sample@example.com, Bee <b@example.com>').map((recipient) => mailPersonName(recipient, memberNames))).toEqual(['이샘플', 'Bee']);
	});

	test('keys messages by mailbox and uid', () => {
		expect(mailMessageKey({ ...baseMessage, mailbox: 'Archive', uid: 42 })).toBe('Archive:42');
	});

	test('wraps message html in a sandbox-friendly document', () => {
		const document = mailHTMLDocument('<p>Hello</p><a href="https://example.com">Open</a>');

		expect(document.includes('<meta http-equiv="Content-Security-Policy"')).toBe(true);
		expect(document.includes('img-src https: http: data: cid:')).toBe(true);
		expect(document.includes("script-src 'none'")).toBe(true);
		expect(document.includes('<body><p>Hello</p><a rel="noopener noreferrer" target="_blank" href="https://example.com">Open</a></body>')).toBe(true);
	});

	test('forces message links to open outside the app shell', () => {
		const document = mailHTMLDocument('<a target="_self" rel="nofollow" href="https://example.com">Open</a>');

		expect(document.includes('<body><a target="_blank" rel="nofollow noopener noreferrer" href="https://example.com">Open</a></body>')).toBe(true);
	});

	test('normalizes unquoted rel attributes when forcing safe link targets', () => {
		const document = mailHTMLDocument('<a rel=opener href="https://example.com">Open</a>');

		expect(document.includes('<body><a target="_blank" rel="opener noopener noreferrer" href="https://example.com">Open</a></body>')).toBe(true);
	});

	test('keeps a whole message document its own head and body, under the reader policy', () => {
		const document = mailHTMLDocument(
			'<!doctype html><html lang="ko"><head><title>마니또</title><link href="https://fonts.example.com/batang.css" rel="stylesheet"></head><body style="margin:0;background-color:#0b2a20;"><table><tr><td>안녕하세요</td></tr></table></body></html>'
		);

		expect(document.includes('<body style="margin:0;background-color:#0b2a20;"><table><tr><td>안녕하세요</td></tr></table></body>')).toBe(true);
		expect(document.includes('<link href="https://fonts.example.com/batang.css" rel="stylesheet">')).toBe(true);
		expect(document.indexOf('Content-Security-Policy')).toBeLessThan(document.indexOf('batang.css'));
		expect(document.match(/<body/g)).toHaveLength(1);
	});

	test('lets the reader measure the message but never run its scripts', () => {
		expect(MAIL_MESSAGE_IFRAME_SANDBOX).toBe('allow-same-origin allow-popups allow-popups-to-escape-sandbox');
		expect(MAIL_MESSAGE_IFRAME_SANDBOX.includes('allow-scripts')).toBe(false);
		expect(mailHTMLDocument('<p>Hello</p>').includes("script-src 'none'")).toBe(true);
	});

	test('reads the display name and the address out of a From header', () => {
		expect(mailSenderName('이샘플 <sample@example.com>')).toBe('이샘플');
		expect(mailSenderAddress('이샘플 <sample@example.com>')).toBe('sample@example.com');
		expect(mailSenderName('"Park, Yesi" <yesi@example.com>')).toBe('Park, Yesi');
	});

	test('falls back to the address when a From header carries no display name', () => {
		expect(mailSenderName('sample@example.com')).toBe('sample@example.com');
		expect(mailSenderAddress('sample@example.com')).toBe('');
		expect(mailSenderName('<sample@example.com>')).toBe('<sample@example.com>');
	});
});
