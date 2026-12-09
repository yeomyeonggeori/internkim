import { describe, expect, test } from 'bun:test';

import { emptyMailAccount } from '../../../src/routes/mail/mail-account-draft';
import {
	createMailForwardDraft,
	createMailReplyDraft,
	defaultMailboxes,
	displayedMailboxes,
	mailApiErrorMessages,
	mailboxDisplayLabel,
	mailboxNameByHint,
	mailboxRoleOf,
	mailboxUnreadCount,
	mailboxUnreadCountText,
	mailMessageBody,
	mailMessageBodyHTML,
	selectedMailboxLabel,
	visibleMailMessages
} from '../../../src/routes/mail/mail-page-utils';
import type { MailMessage } from '../../../src/routes/mail/mail-types';
import { mailText } from '../../../src/routes/mail/text';

const baseMessage: MailMessage = {
	uid: 1,
	mailbox: 'INBOX',
	subject: 'Subject',
	from: 'sender@example.com',
	date: '',
	preview: 'preview',
	isRead: false
};

describe('mail page utils', () => {
	test('creates localized fallback mailboxes', () => {
		expect(defaultMailboxes(mailText.ko).map((mailbox) => mailbox.displayName)).toEqual(['받은편지함', '보낸메일', '임시보관함', '보관함', '휴지통']);
	});

	test('uses remote mailboxes only for configured accounts and hides empty virtual container folders', () => {
		const fallbackMailboxes = defaultMailboxes(mailText.ko);
		const remoteMailboxes = [{ name: 'Remote', displayName: 'Remote', unseen: 0, total: 1 }];

		expect(displayedMailboxes(emptyMailAccount, remoteMailboxes, fallbackMailboxes)).toBe(fallbackMailboxes);
		expect(displayedMailboxes({ ...emptyMailAccount, isConfigured: true }, remoteMailboxes, fallbackMailboxes)).toEqual(remoteMailboxes);

		const gmailMailboxes = [
			{ name: '[Gmail]', displayName: '[Gmail]', unseen: 0, total: 0 },
			{ name: '[Gmail]/휴지통', displayName: '[Gmail]/휴지통', unseen: 0, total: 2 },
			{ name: '[Gmail]/보낸편지함', displayName: '[Gmail]/보낸편지함', unseen: 0, total: 5 },
			{ name: '[Gmail]/스팸함', displayName: '[Gmail]/스팸함', unseen: 3, total: 3 },
			{ name: '[Gmail]/전체보관함', displayName: '[Gmail]/전체보관함', unseen: 41, total: 100 },
			{ name: '[Gmail]/별표편지함', displayName: '[Gmail]/별표편지함', unseen: 0, total: 1 },
			{ name: '[Gmail]/중요', displayName: '[Gmail]/중요', unseen: 18, total: 20 },
			{ name: '[Gmail]/임시보관함', displayName: '[Gmail]/임시보관함', unseen: 0, total: 1 },
			{ name: '[Gmail]/프로젝트', displayName: '[Gmail]/프로젝트', unseen: 0, total: 2 },
			{ name: 'INBOX', displayName: 'INBOX', unseen: 41, total: 50 }
		];
		const shown = displayedMailboxes({ ...emptyMailAccount, isConfigured: true }, gmailMailboxes, fallbackMailboxes);

		expect(shown.map((mailbox) => mailboxRoleOf(mailbox))).toEqual([
			'inbox',
			'sent',
			'drafts',
			'starred',
			'important',
			'all',
			'spam',
			'trash',
			'other'
		]);
		expect(shown.map((mailbox) => mailboxDisplayLabel(mailbox, mailText.ko))).toEqual([
			'받은편지함',
			'보낸메일',
			'임시보관함',
			'별표편지함',
			'중요',
			'전체메일',
			'스팸함',
			'휴지통',
			'프로젝트'
		]);
		expect(selectedMailboxLabel(shown, '[Gmail]/휴지통', mailText.ko)).toBe('휴지통');
		expect(selectedMailboxLabel(shown, 'INBOX', mailText.ko)).toBe('받은편지함');
	});

	test('filters unread messages', () => {
		const messages = [baseMessage, { ...baseMessage, uid: 2, isRead: true }];

		expect(visibleMailMessages(messages, true)).toEqual([baseMessage]);
	});

	test('formats mailbox counts from server mailbox status', () => {
		const mailboxes = [{ name: 'INBOX', displayName: 'INBOX', unseen: 3, total: 10 }];

		expect(mailboxUnreadCount(mailboxes[0])).toBe(3);
		expect(mailboxUnreadCountText(mailboxes[0], mailText.ko)).toBe('읽지 않음 3개');
	});

	test('does not show negative unread counts', () => {
		const mailbox = { name: 'INBOX', displayName: 'INBOX', unseen: -1, total: 10 };

		expect(mailboxUnreadCount(mailbox)).toBe(0);
		expect(mailboxUnreadCountText(mailbox, mailText.ko)).toBe('읽지 않음 0개');
	});

	test('builds message body and reply draft values', () => {
		const message = { ...baseMessage, body: 'body', bodyHTML: ' <p>html</p> ' };

		expect(mailMessageBody(message)).toBe('body');
		expect(mailMessageBodyHTML(message)).toBe('<p>html</p>');
		expect(createMailReplyDraft(message)).toEqual({ to: 'sender@example.com', cc: '', bcc: '', subject: 'Re: Subject', body: '' });
		expect(createMailReplyDraft({ ...message, subject: 're: Subject' }).subject).toBe('re: Subject');
	});

	test('forward drafts keep the recipient empty and quote the original message', () => {
		const message = { ...baseMessage, subject: 'Subject', body: 'Original body' };
		const forwardDraft = createMailForwardDraft(message, 'Header line');

		expect(forwardDraft.to).toBe('');
		expect(forwardDraft.subject).toBe('Fwd: Subject');
		expect(forwardDraft.body).toBe('\n\nHeader line\nOriginal body');
		expect(createMailForwardDraft({ ...message, subject: 'fwd: Subject' }, 'Header line').subject).toBe('fwd: Subject');
	});

	test('finds mailbox names by hint and builds api error messages', () => {
		const mailboxes = defaultMailboxes(mailText.ko);

		expect(mailboxNameByHint(mailboxes, ['trash'])).toBe('Trash');
		expect(mailApiErrorMessages('fallback', 'unavailable')).toEqual({ fallback: 'fallback', serviceUnavailable: 'unavailable' });
	});
});
