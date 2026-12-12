import { environmentOf } from '$lib/server/agent-request';
import { theAppAddressAnswering } from '$lib/server/company-host-redirect';
import { callingMember, type CallingMember } from '$lib/server/member-request';
import type { ToolPlace } from '$lib/server/public-api/record/company';
import { descriptorTheTokenReaches } from '$lib/server/public-api/tool-call';
import { sendToolName } from './email-send';
import { ResendRefusal } from './resend-refusal';

export type EmailCall = { request: Request; url: URL; platform: App.Platform | undefined };

export type EmailCaller = { place: ToolPlace; member: CallingMember };

export async function emailCallerOf(call: EmailCall): Promise<EmailCaller> {
	if (!call.request.headers.get('authorization')?.startsWith('Bearer ')) {
		throw new ResendRefusal(401, 'missing_api_key', 'Missing API key in the authorization header. Include the following header Authorization: Bearer YOUR_API_KEY in the request.');
	}
	const environment = environmentOf(call.platform);
	const member = await callingMember(call.request, environment);
	const backgroundWork = call.platform?.context?.waitUntil.bind(call.platform.context);
	return { place: { environment, appAddress: theAppAddressAnswering(environment, call.url), backgroundWork }, member };
}

export async function emailSenderOf(call: EmailCall): Promise<EmailCaller> {
	const caller = await emailCallerOf(call);
	descriptorTheTokenReaches(sendToolName, caller.member);
	return caller;
}

export async function bodyOf(request: Request): Promise<unknown> {
	try {
		return await request.json();
	} catch {
		throw new ResendRefusal(400, 'validation_error', 'The request body is not valid JSON.');
	}
}
