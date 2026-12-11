import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { ResendTag } from './resend-email';
import { ResendRefusal } from './resend-refusal';

export type SentEmailRecord = {
	messageID: string;
	sender: string;
	to: string[];
	cc: string[];
	bcc: string[];
	replyTo: string[];
	subject: string;
	tags: ResendTag[];
};

const sentEmailColumns = 'id, message_id, sender, to_addresses, cc_addresses, bcc_addresses, reply_to_addresses, subject, tags, created_at';

const sentEmailRowSchema = z.object({
	id: z.string(),
	message_id: z.string(),
	sender: z.string(),
	to_addresses: z.array(z.string()),
	cc_addresses: z.array(z.string()),
	bcc_addresses: z.array(z.string()),
	reply_to_addresses: z.array(z.string()),
	subject: z.string(),
	tags: z.array(z.object({ name: z.string(), value: z.string() })),
	created_at: z.string()
});

const uuidGrammar = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function recordSentEmail(caller: SupabaseClient, memberID: string, sent: SentEmailRecord): Promise<string> {
	const recorded = await caller
		.from('sent_email')
		.insert({
			member_id: memberID,
			message_id: sent.messageID,
			sender: sent.sender,
			to_addresses: sent.to,
			cc_addresses: sent.cc,
			bcc_addresses: sent.bcc,
			reply_to_addresses: sent.replyTo,
			subject: sent.subject,
			tags: sent.tags
		})
		.select('id')
		.single();
	if (recorded.error) throw new Error(`sent_email was not recorded: ${recorded.error.message}`);
	return z.object({ id: z.string() }).parse(recorded.data).id;
}

export async function sentEmailAsResendShowsIt(caller: SupabaseClient, id: string): Promise<Record<string, unknown>> {
	if (!uuidGrammar.test(id)) throw new ResendRefusal(422, 'invalid_parameter', 'The `id` must be a valid UUID.');
	const read = await caller.from('sent_email').select(sentEmailColumns).eq('id', id).maybeSingle();
	if (read.error) throw new Error(`sent_email was not read: ${read.error.message}`);
	if (!read.data) throw new ResendRefusal(404, 'not_found', 'Email not found');
	const row = sentEmailRowSchema.parse(read.data);
	return {
		object: 'email',
		id: row.id,
		message_id: row.message_id,
		to: row.to_addresses,
		from: row.sender,
		created_at: row.created_at,
		subject: row.subject,
		html: null,
		text: null,
		bcc: row.bcc_addresses,
		cc: row.cc_addresses,
		reply_to: row.reply_to_addresses,
		last_event: 'sent',
		scheduled_at: null,
		tags: row.tags
	};
}
