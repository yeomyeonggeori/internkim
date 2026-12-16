import type { RecordCaller } from './kept-file-notice.ts';
import type { NoticeMail, SendNoticeMail } from './notice-mail.ts';

export type HoldToTell = { company_id: string; company_name: string; reason: string; detail: string; first_held_at: string };

export function operatorMailOf(hold: HoldToTell, operatorAddress: string): NoticeMail {
	const subject = `Kept attachments of ${hold.company_name} are held back: ${hold.reason}`;
	const text = [
		`Company: ${hold.company_name} (${hold.company_id})`,
		`Held since: ${hold.first_held_at}`,
		`Why: ${hold.reason}`,
		hold.detail,
		'Nothing of this company leaves storage until the hold is lifted. This mail repeats once a day while the hold stands; file_release_hold lists every hold.'
	].join('\n\n');
	const html = `<pre style="font-family:ui-monospace,monospace;white-space:pre-wrap">${text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</pre>`;
	return { to: operatorAddress, subject, text, html };
}

export async function tellTheOperator(client: RecordCaller, sendMail: SendNoticeMail | null, operatorAddress: string): Promise<string[]> {
	const owed = await client.rpc('file_release_holds_to_tell');
	if (owed.error) throw new Error(`the holds to tell the operator could not be listed: ${owed.error.message}`);
	const holds = (owed.data ?? []) as HoldToTell[];
	const untold: string[] = [];
	for (const hold of holds) {
		const named = `${hold.company_id} ${hold.reason}`;
		if (!sendMail || !operatorAddress) {
			untold.push(`${named}: no FILE_RELEASE_OPERATOR_EMAIL or mail sender is set`);
			continue;
		}
		try {
			await sendMail(operatorMailOf(hold, operatorAddress));
		} catch (failure) {
			untold.push(`${named}: ${failure instanceof Error ? failure.message : String(failure)}`);
			continue;
		}
		const told = await client.rpc('file_release_hold_told', { company: hold.company_id, told_reason: hold.reason });
		if (told.error) throw new Error(`the operator was told of ${named} but it was not recorded: ${told.error.message}`);
	}
	return untold;
}
