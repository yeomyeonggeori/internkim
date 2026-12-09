import type { ComposeDraft, MailAccount, Mailbox, MailMessage } from './mail-types';
import type { mailText } from './text';
import type { PageText } from '$lib/i18n/page-text.svelte';

type MailPageText = PageText<typeof mailText>;

export type MailMailboxRole =
	| 'inbox'
	| 'sent'
	| 'drafts'
	| 'starred'
	| 'important'
	| 'archive'
	| 'all'
	| 'spam'
	| 'trash'
	| 'other';

const MAILBOX_ROLE_ORDER: Record<MailMailboxRole, number> = {
	inbox: 0,
	sent: 1,
	drafts: 2,
	starred: 3,
	important: 4,
	archive: 5,
	all: 6,
	spam: 7,
	trash: 8,
	other: 9
};

const MAILBOX_ROLE_ALIASES: Record<Exclude<MailMailboxRole, 'other'>, readonly string[]> = {
	inbox: ['inbox', '받은편지함', '받은메일함', '받은메일'],
	sent: ['sent', 'sent mail', 'sent messages', 'sent items', '보낸편지함', '보낸메일함', '보낸메일'],
	drafts: ['draft', 'drafts', '임시보관함', '임시저장함'],
	starred: ['starred', 'flagged', '별표편지함', '별표메일함', '별표'],
	important: ['important', '중요', '중요메일함', '중요편지함'],
	archive: ['archive', '보관함'],
	all: ['all mail', 'all', '전체보관함', '전체메일함', '전체메일'],
	spam: ['spam', 'junk', 'junk e-mail', '스팸함', '스팸메일함'],
	trash: ['trash', 'deleted', 'deleted items', 'deleted messages', 'bin', '휴지통']
};

const PROVIDER_CONTAINER_PREFIX = /^\[(?:gmail|google mail)\]\//i;

export function stripMailboxContainerPrefix(rawName: string): string {
	return rawName.trim().replace(PROVIDER_CONTAINER_PREFIX, '');
}

function roleForCandidate(candidate: string): MailMailboxRole {
	const normalized = stripMailboxContainerPrefix(candidate).trim().toLowerCase();
	if (!normalized) return 'other';
	for (const [role, aliases] of Object.entries(MAILBOX_ROLE_ALIASES) as Array<[Exclude<MailMailboxRole, 'other'>, readonly string[]]>) {
		if (aliases.includes(normalized)) return role;
	}
	return 'other';
}

export function mailboxRoleOf(mailbox: Pick<Mailbox, 'name' | 'displayName'>): MailMailboxRole {
	const fromDisplay = roleForCandidate(mailbox.displayName);
	if (fromDisplay !== 'other') return fromDisplay;
	return roleForCandidate(mailbox.name);
}

export function mailboxDisplayLabel(mailbox: Pick<Mailbox, 'name' | 'displayName'>, text: MailPageText): string {
	const role = mailboxRoleOf(mailbox);
	if (role !== 'other') return text.defaultMailboxes[role];
	return stripMailboxContainerPrefix(mailbox.displayName || mailbox.name) || mailbox.name;
}

export function hasOverlappingMailboxes(mailboxes: readonly Pick<Mailbox, 'name' | 'displayName'>[]): boolean {
	return mailboxes.some((mailbox) => {
		const role = mailboxRoleOf(mailbox);
		return role === 'all' || role === 'important' || role === 'starred';
	});
}

function isVirtualContainerMailbox(mailbox: Mailbox, allMailboxes: readonly Mailbox[]): boolean {
	if (mailbox.total > 0 || mailbox.unseen > 0) return false;
	const prefix = `${mailbox.name}/`;
	return allMailboxes.some((candidate) => candidate.name !== mailbox.name && candidate.name.startsWith(prefix));
}

export function defaultMailboxes(text: MailPageText): Mailbox[] {
	return [
		{ name: 'INBOX', displayName: text.defaultMailboxes.inbox, unseen: 0, total: 0 },
		{ name: 'Sent', displayName: text.defaultMailboxes.sent, unseen: 0, total: 0 },
		{ name: 'Drafts', displayName: text.defaultMailboxes.drafts, unseen: 0, total: 0 },
		{ name: 'Archive', displayName: text.defaultMailboxes.archive, unseen: 0, total: 0 },
		{ name: 'Trash', displayName: text.defaultMailboxes.trash, unseen: 0, total: 0 }
	];
}

export function displayedMailboxes(account: MailAccount, mailboxes: Mailbox[], fallbackMailboxes: Mailbox[]) {
	if (!account.isConfigured || !mailboxes.length) return fallbackMailboxes;
	return mailboxes
		.filter((mailbox) => !isVirtualContainerMailbox(mailbox, mailboxes))
		.sort((first, second) => MAILBOX_ROLE_ORDER[mailboxRoleOf(first)] - MAILBOX_ROLE_ORDER[mailboxRoleOf(second)]);
}

export function visibleMailMessages(messages: MailMessage[], isUnreadOnly: boolean) {
	return messages.filter((message) => !isUnreadOnly || !message.isRead);
}

export function selectedMailboxLabel(mailboxes: Mailbox[], selectedMailbox: string, text?: MailPageText) {
	const mailbox = mailboxes.find((candidateMailbox) => candidateMailbox.name === selectedMailbox);
	if (mailbox && text) return mailboxDisplayLabel(mailbox, text);
	if (mailbox) return stripMailboxContainerPrefix(mailbox.displayName || mailbox.name) || mailbox.name;
	if (text) return mailboxDisplayLabel({ name: selectedMailbox, displayName: selectedMailbox }, text);
	return stripMailboxContainerPrefix(selectedMailbox);
}

export function mailboxUnreadCount(mailbox: Mailbox) {
	return Math.max(mailbox.unseen, 0);
}

export function mailboxUnreadCountText(mailbox: Mailbox, text: MailPageText) {
	return text.mailboxUnreadCount.replace('{count}', String(mailboxUnreadCount(mailbox)));
}

export function mailMessageBody(message: MailMessage | null) {
	return message?.body || message?.preview || '';
}

export function mailMessageBodyHTML(message: MailMessage | null) {
	return message?.bodyHTML?.trim() || '';
}

export function createMailReplyDraft(message: MailMessage): ComposeDraft {
	return {
		to: message.from,
		cc: '',
		bcc: '',
		subject: message.subject.toLowerCase().startsWith('re:') ? message.subject : `Re: ${message.subject}`,
		body: ''
	};
}

export function createMailForwardDraft(message: MailMessage, quotedHeader: string): ComposeDraft {
	return {
		to: '',
		cc: '',
		bcc: '',
		subject: message.subject.toLowerCase().startsWith('fwd:') ? message.subject : `Fwd: ${message.subject}`,
		body: `\n\n${quotedHeader}\n${mailMessageBody(message)}`
	};
}

export const MAIL_MOVE_TARGET_HINTS = {
	archive: ['archive', '보관'],
	junk: ['junk', 'spam', '스팸'],
	trash: ['trash', 'deleted', '휴지통']
} as const satisfies Record<string, readonly string[]>;

export type MailMoveTarget = keyof typeof MAIL_MOVE_TARGET_HINTS;

export function mailboxNameByHint(mailboxes: Mailbox[], hints: readonly string[]) {
	const normalizedHints = hints.map((hint) => hint.toLowerCase());
	return mailboxes.find((mailbox) => {
		const name = mailbox.name.toLowerCase();
		const displayName = mailbox.displayName.toLowerCase();
		return normalizedHints.some((hint) => name.includes(hint) || displayName.includes(hint));
	})?.name;
}

export function availableMailMoveTargets(mailboxes: Mailbox[]) {
	const targets = Object.keys(MAIL_MOVE_TARGET_HINTS) as MailMoveTarget[];
	return targets.filter((target) => mailboxNameByHint(mailboxes, MAIL_MOVE_TARGET_HINTS[target]));
}

export function mailApiErrorMessages(fallback: string, serviceUnavailable: string) {
	return { fallback, serviceUnavailable };
}

