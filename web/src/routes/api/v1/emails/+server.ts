import { json } from '@sveltejs/kit';
import { bodyOf, emailSenderOf } from '$lib/server/email-api/email-caller';
import { answeredOnce, idempotencyKeyOf } from '$lib/server/email-api/email-idempotency';
import { sendEmail } from '$lib/server/email-api/email-send';
import { emailRequestedBy } from '$lib/server/email-api/resend-email';
import { answeredAsResend } from '$lib/server/email-api/resend-refusal';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (call) =>
	answeredAsResend(async () => {
		const { place, member } = await emailSenderOf(call);
		const key = idempotencyKeyOf(call.request);
		const body = await bodyOf(call.request);
		const email = emailRequestedBy(body);
		return json(await answeredOnce(member.caller, key, body, () => sendEmail(place, member, email)));
	});
