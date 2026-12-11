import { describe, expect, test } from 'bun:test';

import {
	normalizeMailAccountResponse,
	normalizeMailAttachmentContentResponse,
	normalizeMailBootstrapResponse,
	normalizeMailboxesResponse,
	normalizeMailMessageDetailResponse,
	normalizeMailMessagesResponse
} from '../../../src/routes/mail/mail-api-normalizers';

describe('mail api response normalizers', () => {
	test('keeps only typed account fields', () => {
		expect(
			normalizeMailAccountResponse({
				email: 'member@example.com',
				imapPort: 993,
				smtpPort: '587',
				isConfigured: true,
				hasIMAPPassword: 1,
				hasSMTPPassword: false
			})
		).toEqual({
			email: 'member@example.com',
			imapPort: 993,
			isConfigured: true,
			hasSMTPPassword: false
		});
	});

	test('drops malformed mailboxes', () => {
		expect(
			normalizeMailboxesResponse({
				mailboxes: [
					{ name: 'INBOX', displayName: 'Inbox', unseen: 2, total: 10 },
					{ displayName: 'Missing name', unseen: 1 },
					{ name: 'Archive', unseen: 'bad', total: 3 }
				]
			})
		).toEqual([
			{ name: 'INBOX', displayName: 'Inbox', unseen: 2, total: 10 },
			{ name: 'Archive', displayName: 'Archive', unseen: 0, total: 3 }
		]);
	});

	test('normalizes list messages and cursor', () => {
		expect(
			normalizeMailMessagesResponse({
				messages: [
					{ uid: 1, mailbox: 'INBOX', subject: 'Subject', from: 'sender@example.com', date: 'today', preview: 'hello', isRead: true },
					{ uid: '2', mailbox: 'INBOX' }
				],
				nextCursor: 'cursor'
			})
		).toEqual({
			messages: [{ uid: 1, mailbox: 'INBOX', subject: 'Subject', from: 'sender@example.com', date: 'today', preview: 'hello', isRead: true }],
			nextCursor: 'cursor'
		});
	});

	test('normalizes message detail body fields', () => {
		expect(
			normalizeMailMessageDetailResponse({
				uid: 1,
				mailbox: 'INBOX',
				body: 'plain',
				bodyHTML: '<p>html</p>',
				isRead: false
			})
		).toEqual({
			uid: 1,
			mailbox: 'INBOX',
			subject: '',
			from: '',
			date: '',
			preview: '',
			body: 'plain',
			bodyHTML: '<p>html</p>',
			isRead: false
		});
	});

	test('keeps a sender logo address only when it is https', () => {
		const logoURL = 'https://example.com/logo.svg';
		expect(normalizeMailMessageDetailResponse({ uid: 1, mailbox: 'INBOX', senderLogoURL: logoURL })?.senderLogoURL).toBe(logoURL);
		expect(normalizeMailMessageDetailResponse({ uid: 1, mailbox: 'INBOX', senderLogoURL: 'javascript:alert(1)' })?.senderLogoURL).toBeUndefined();
	});

	test('keeps attachment metadata whose part number an IMAP server could answer', () => {
		const detail = normalizeMailMessageDetailResponse({
			uid: 1,
			mailbox: 'INBOX',
			attachments: [
				{ partID: '2', filename: 'report.pdf', contentType: 'application/pdf', size: 1200, contentID: '', isInline: false },
				{ partID: '1.2', contentType: 'image/png', size: '300', contentID: 'logo@example.com', isInline: true },
				{ partID: '../2', filename: 'escape.pdf' },
				{ filename: 'no-part.pdf' },
				'report.pdf'
			]
		});
		expect(detail.attachments).toEqual([
			{ partID: '2', filename: 'report.pdf', contentType: 'application/pdf', size: 1200, contentID: '', isInline: false },
			{ partID: '1.2', filename: '', contentType: 'image/png', size: 0, contentID: 'logo@example.com', isInline: true }
		]);
	});

	test('keeps hasAttachments only when it is a boolean', () => {
		const { messages } = normalizeMailMessagesResponse({
			messages: [
				{ uid: 1, mailbox: 'INBOX', hasAttachments: true },
				{ uid: 2, mailbox: 'INBOX', hasAttachments: 'yes' }
			]
		});
		expect(messages.map((message) => message.hasAttachments)).toEqual([true, undefined]);
	});

	test('reads an attachment answer only when it carries the bytes', () => {
		expect(normalizeMailAttachmentContentResponse({ filename: 'report.pdf', contentType: 'application/pdf', size: 9, contentBase64: 'JVBERi0xLjQK' })).toEqual({
			filename: 'report.pdf',
			contentType: 'application/pdf',
			contentBase64: 'JVBERi0xLjQK'
		});
		expect(normalizeMailAttachmentContentResponse({ filename: 'report.pdf', contentType: 'application/pdf' })).toBeUndefined();
	});

	test('normalizes bootstrap cached state', () => {
		expect(
			normalizeMailBootstrapResponse({
				account: { email: 'member@example.com', isConfigured: true },
				mailboxes: [{ name: 'INBOX', displayName: 'Inbox', unseen: 1, total: 3 }],
				messages: [{ uid: 3, mailbox: 'INBOX', subject: 'Cached' }],
				nextCursor: 'older',
				hasCachedMailboxes: true,
				hasCachedMessages: true
			})
		).toEqual({
			account: { email: 'member@example.com', isConfigured: true },
			mailboxes: [{ name: 'INBOX', displayName: 'Inbox', unseen: 1, total: 3 }],
			messages: [{ uid: 3, mailbox: 'INBOX', subject: 'Cached', from: '', date: '', preview: '', isRead: false }],
			nextCursor: 'older',
			hasCachedMailboxes: true,
			hasCachedMessages: true
		});
	});
});
