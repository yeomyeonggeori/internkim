import type { CallingMember } from '$lib/server/member-request';
import { mailAccountOfMember, type MailAccount } from '$lib/server/mail-account';
import { ResendRefusal } from './resend-refusal';

export type Mailbox = { name: string; address: string };

export type Sender = Mailbox & { givenName: string };

const mailboxGrammar = /^\s*"?([^"<]*?)"?\s*<([^<>\s]+)>\s*$/;

export async function connectedAccountOf(member: CallingMember): Promise<Mailbox> {
	const account = await mailAccountOfMember(member.record, member.memberID);
	const address = account ? mailboxOf(account.FromAddress).address : '';
	if (!account || !address) {
		throw new ResendRefusal(403, 'validation_error', 'No mail account is connected for this API key. Connect one on the Mail page, then send again.');
	}
	return { name: displayNameOf(account), address };
}

export function senderOf(account: Mailbox, from: string | null | undefined): Sender {
	if (!from) return { ...account, givenName: '' };
	const given = mailboxOf(from);
	if (given.address.toLowerCase() !== account.address.toLowerCase()) {
		throw new ResendRefusal(
			403,
			'validation_error',
			`\`${given.address}\` is not the mail account this API key sends from. Send from \`${account.address}\` or leave \`from\` out.`
		);
	}
	return { name: given.name || account.name, address: account.address, givenName: given.name };
}

export function formattedMailbox(mailbox: Mailbox): string {
	return mailbox.name ? `${mailbox.name} <${mailbox.address}>` : mailbox.address;
}

function mailboxOf(written: string): Mailbox {
	const named = mailboxGrammar.exec(written);
	if (named) return { name: named[1].trim(), address: named[2].trim() };
	return { name: '', address: written.trim() };
}

function displayNameOf(account: MailAccount): string {
	return account.DisplayName.trim() || mailboxOf(account.FromAddress).name;
}
