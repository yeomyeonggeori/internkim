import { json } from '@sveltejs/kit';
import { bodyOf, emailSenderOf } from '$lib/server/email-api/email-caller';
import { answeredOnce, idempotencyKeyOf } from '$lib/server/email-api/email-idempotency';
import { sendBatch } from '$lib/server/email-api/email-send';
import { emailRequestedBy } from '$lib/server/email-api/resend-email';
import { ResendRefusal, answeredAsResend } from '$lib/server/email-api/resend-refusal';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (call) =>
	answeredAsResend(async () => {
		const { place, member } = await emailSenderOf(call);
		const key = idempotencyKeyOf(call.request);
		const body = await bodyOf(call.request);
		if (!Array.isArray(body)) throw new ResendRefusal(422, 'validation_error', 'A batch is a JSON array of emails.');
		const emails = body.map(emailRequestedBy);
		return json(await answeredOnce(member.caller, key, body, () => sendBatch(place, member, emails)));
	});
