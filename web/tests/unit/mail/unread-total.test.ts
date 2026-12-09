import { describe, expect, test } from 'bun:test';
import { mailUnreadTotal } from '../../../src/lib/mail/unread-total';

describe('what the rail counts as unread in mail', () => {
	test('counts only unseen messages in the inbox and ignores other mailboxes', () => {
		const total = mailUnreadTotal([
			{ name: 'INBOX', unseen: 4 },
			{ name: 'Sent', unseen: 2 },
			{ name: 'Trash', unseen: 11 },
			{ name: 'Junk', unseen: 9 }
		]);
		expect(total).toBe(4);
	});

	test('matches the configured default mailbox case-insensitively and falls back to INBOX', () => {
		expect(
			mailUnreadTotal(
				[
					{ name: 'INBOX', unseen: 1 },
					{ name: 'Priority', unseen: 5 }
				],
				'priority'
			)
		).toBe(5);
		expect(mailUnreadTotal([{ name: 'Inbox', unseen: 3 }], 'Missing')).toBe(3);
	});

	test('clamps missing, negative, or non-finite counts to zero', () => {
		expect(mailUnreadTotal([])).toBe(0);
		expect(mailUnreadTotal([{ name: 'INBOX', unseen: -2 }])).toBe(0);
		expect(mailUnreadTotal([{ name: 'INBOX', unseen: Number.NaN }])).toBe(0);
	});
});
