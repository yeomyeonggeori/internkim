import { z } from 'zod';
import type { CallingMember } from '$lib/server/member-request';
import type { ToolPlace } from '$lib/server/public-api/record/company';
import { toolCalledByMember } from '$lib/server/public-api/tool-call';
import { filesOfAttachments, workspacePathsOf } from './email-attachments';
import { connectedAccountOf, formattedMailbox, senderOf, type Sender } from './email-sender';
import { addressesOf, type ResendEmail } from './resend-email';
import { ResendRefusal, refusalWithStatus } from './resend-refusal';
import { recordSentEmail } from './sent-email';

export const sendToolName = 'mail_message_send';

const largestBatch = 100;

const sentSchema = z.object({ result: z.object({ messageID: z.string().min(1) }) });

const hostSaidSchema = z.object({ message: z.string().optional(), error: z.string().optional() });

type AddressedEmail = { email: ResendEmail; sender: Sender };

export async function sendEmail(place: ToolPlace, member: CallingMember, email: ResendEmail): Promise<{ id: string }> {
	const sender = senderOf(await connectedAccountOf(member), email.from);
	const files = await filesOfAttachments(email.attachments ?? []);
	const attachmentPaths = await workspacePathsOf(place.environment, member, files);
	return { id: await sentAndRecorded(place, member, { email, sender }, attachmentPaths) };
}

export async function sendBatch(place: ToolPlace, member: CallingMember, emails: ResendEmail[]): Promise<{ data: Array<{ id: string }> }> {
	if (emails.length === 0 || emails.length > largestBatch) {
		throw new ResendRefusal(422, 'validation_error', `A batch holds between 1 and ${largestBatch} emails.`);
	}
	if (emails.some((email) => (email.attachments ?? []).length > 0)) {
		throw new ResendRefusal(422, 'validation_error', 'The `attachments` field is not supported in a batch.');
	}
	const account = await connectedAccountOf(member);
	const addressed = emails.map((email) => ({ email, sender: senderOf(account, email.from) }));
	const data: Array<{ id: string }> = [];
	for (const each of addressed) data.push({ id: await sentAndRecorded(place, member, each, []) });
	return { data };
}

async function sentAndRecorded(place: ToolPlace, member: CallingMember, addressed: AddressedEmail, attachmentPaths: string[]): Promise<string> {
	const { email, sender } = addressed;
	const messageID = await sentByTheCompany(place, member, toolInputOf(addressed, attachmentPaths));
	return recordSentEmail(member.caller, member.memberID, {
		messageID,
		sender: formattedMailbox(sender),
		to: addressesOf(email.to),
		cc: addressesOf(email.cc),
		bcc: addressesOf(email.bcc),
		replyTo: addressesOf(email.reply_to),
		subject: email.subject,
		tags: email.tags ?? []
	});
}

async function sentByTheCompany(place: ToolPlace, member: CallingMember, input: Record<string, unknown>): Promise<string> {
	const answer = await toolCalledByMember(place, member, sendToolName, { input });
	if (answer.status >= 300) throw refusalWithStatus(answer.status, hostSaid(answer.body));
	const sent = sentSchema.safeParse(answer.body);
	if (!sent.success) throw refusalWithStatus(502, `The company computer answered without the Message-ID of the email: ${JSON.stringify(answer.body)}`);
	return sent.data.result.messageID;
}

function hostSaid(body: unknown): string {
	const said = hostSaidSchema.safeParse(body);
	const sentence = said.success ? said.data.message || said.data.error : undefined;
	return sentence || `The company computer refused the email: ${JSON.stringify(body)}`;
}

function toolInputOf({ email, sender }: AddressedEmail, attachmentPaths: string[]): Record<string, unknown> {
	const input: Record<string, unknown> = {
		to: addressesOf(email.to),
		subject: email.subject,
		cc: addressesOf(email.cc),
		bcc: addressesOf(email.bcc),
		replyTo: addressesOf(email.reply_to),
		text: email.text ?? '',
		html: email.html ?? '',
		fromName: sender.givenName,
		headers: Object.entries(email.headers ?? {}).map(([name, value]) => `${name}: ${value}`),
		attachments: attachmentPaths
	};
	return Object.fromEntries(Object.entries(input).filter(([, value]) => !isEmpty(value)));
}

function isEmpty(value: unknown): boolean {
	return value === '' || (Array.isArray(value) && value.length === 0);
}
