import { json } from '@sveltejs/kit';
import { emailCallerOf } from '$lib/server/email-api/email-caller';
import { answeredAsResend } from '$lib/server/email-api/resend-refusal';
import { sentEmailAsResendShowsIt } from '$lib/server/email-api/sent-email';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = (call) =>
	answeredAsResend(async () => {
		const { member } = await emailCallerOf(call);
		return json(await sentEmailAsResendShowsIt(member.caller, call.params.id));
	});
