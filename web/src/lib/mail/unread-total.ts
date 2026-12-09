export type MailUnreadMailbox = {
	name: string;
	unseen: number;
};

export function mailUnreadTotal(mailboxes: readonly MailUnreadMailbox[], defaultMailbox = 'INBOX'): number {
	const target = (defaultMailbox || 'INBOX').trim().toLowerCase();
	const inbox =
		mailboxes.find((mailbox) => mailbox.name.trim().toLowerCase() === target) ??
		mailboxes.find((mailbox) => mailbox.name.trim().toLowerCase() === 'inbox');
	if (!inbox || !Number.isFinite(inbox.unseen)) return 0;
	return Math.max(0, Math.floor(inbox.unseen));
}
