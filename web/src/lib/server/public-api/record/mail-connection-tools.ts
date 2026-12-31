import { shownMailAccount, keepMailAccount, mailAccountOfMember, type MailAccount } from '$lib/server/mail-account';
import type { MailConnectionUpdateInput, MailConnectionUpdateResult } from '../catalog/mail';
import { TargetMissing } from '../refusal';
import type { RecordContext } from './company';

export async function mailConnectionUpdate(
	{ accountDirectory, companyID, requesterID }: RecordContext,
	changes: MailConnectionUpdateInput
): Promise<MailConnectionUpdateResult> {
	const held = await mailAccountOfMember(accountDirectory, requesterID);
	if (!held) {
		throw new TargetMissing('no mail account is connected yet. The requester connects one in the app, on the mail page, where its password is typed', 'mail_not_connected');
	}
	return shownMailAccount(await keepMailAccount(accountDirectory, { companyID, memberID: requesterID }, withChanges(held, changes)));
}

function withChanges(held: MailAccount, { displayName, defaultMailbox, sentMailbox }: MailConnectionUpdateInput): MailAccount {
	return {
		...held,
		DisplayName: displayName ?? held.DisplayName,
		DefaultMailbox: defaultMailbox ?? held.DefaultMailbox,
		SentMailbox: sentMailbox ?? held.SentMailbox
	};
}
