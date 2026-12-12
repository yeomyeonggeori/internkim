import { z } from 'zod';
import { ResendRefusal } from './resend-refusal';

const largestRecipientList = 50;
const tagGrammar = /^[A-Za-z0-9_-]{1,256}$/;

const addressesSchema = z.union([z.string(), z.array(z.string())]);

const attachmentSchema = z.object({
	filename: z.string().nullish(),
	content: z.string().nullish(),
	path: z.string().nullish(),
	content_type: z.string().nullish(),
	content_id: z.string().nullish()
});

const tagSchema = z.object({
	name: z.string().regex(tagGrammar, 'a tag name holds only ASCII letters, numbers, underscores or dashes, up to 256 of them'),
	value: z.string().regex(tagGrammar, 'a tag value holds only ASCII letters, numbers, underscores or dashes, up to 256 of them')
});

const resendEmailSchema = z.object({
	from: z.string().nullish(),
	to: addressesSchema,
	subject: z.string(),
	cc: addressesSchema.nullish(),
	bcc: addressesSchema.nullish(),
	reply_to: addressesSchema.nullish(),
	html: z.string().nullish(),
	text: z.string().nullish(),
	headers: z.record(z.string(), z.string()).nullish(),
	attachments: z.array(attachmentSchema).nullish(),
	tags: z.array(tagSchema).nullish(),
	scheduled_at: z.string().nullish(),
	template: z.unknown().optional(),
	topic_id: z.string().nullish()
});

export type ResendEmail = z.infer<typeof resendEmailSchema>;

export type ResendAttachment = z.infer<typeof attachmentSchema>;

export type ResendTag = z.infer<typeof tagSchema>;

const requiredFields = ['to', 'subject'];

const fieldsThisAPIDoesNotTake: Array<'scheduled_at' | 'template' | 'topic_id'> = ['scheduled_at', 'template', 'topic_id'];

export function emailRequestedBy(body: unknown): ResendEmail {
	refuseMissingFields(body);
	const parsed = resendEmailSchema.safeParse(body);
	if (!parsed.success) throw new ResendRefusal(422, 'validation_error', sentenceOf(parsed.error));
	const email = parsed.data;
	refuseFieldsThisAPIDoesNotTake(email);
	if (!email.html && !email.text) throw new ResendRefusal(422, 'validation_error', 'Missing `html` or `text` field.');
	if (addressesOf(email.to).length > largestRecipientList) {
		throw new ResendRefusal(422, 'validation_error', `The \`to\` field holds more than ${largestRecipientList} addresses.`);
	}
	if ((email.attachments ?? []).some((attachment) => !attachment.content && !attachment.path)) {
		throw new ResendRefusal(422, 'invalid_attachment', 'Attachment must have either a `content` or `path`.');
	}
	return email;
}

export function addressesOf(addresses: string | string[] | null | undefined): string[] {
	const listed = typeof addresses === 'string' ? [addresses] : (addresses ?? []);
	return listed.map((address) => address.trim()).filter((address) => address !== '');
}

function refuseMissingFields(body: unknown): void {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		throw new ResendRefusal(422, 'validation_error', 'The request body must be a JSON object.');
	}
	const missing = requiredFields.find((field) => !(field in body) || Reflect.get(body, field) == null);
	if (missing) throw new ResendRefusal(422, 'missing_required_field', `Missing \`${missing}\` field.`);
}

function refuseFieldsThisAPIDoesNotTake(email: ResendEmail): void {
	const given = fieldsThisAPIDoesNotTake.find((field) => email[field] != null);
	if (!given) return;
	throw new ResendRefusal(422, 'validation_error', `The \`${given}\` field is not supported here: this API sends each email at once, as written.`);
}

function sentenceOf(error: z.ZodError): string {
	const issue = error.issues[0];
	const field = issue.path.map(String).join('.');
	return `Invalid \`${field}\` field: ${issue.message}`;
}
