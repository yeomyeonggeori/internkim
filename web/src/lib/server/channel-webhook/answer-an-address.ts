import { error, json } from '@sveltejs/kit';
import { environmentOf } from '$lib/server/agent-request';
import { theAppAddressAnswering } from '$lib/server/company-host-redirect';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import { answerOfRefusal, Refusal } from '$lib/server/public-api/refusal';
import type { WebhookGiver, WebhookWithItsAddress } from './give-an-address';

export async function answerWithAnAddress(
	{ request, url, platform }: { request: Request; url: URL; platform: App.Platform | undefined },
	give: (giver: WebhookGiver) => Promise<WebhookWithItsAddress>
): Promise<Response> {
	const environment = environmentOf(platform);
	const member = await callingMember(request, environment);
	if (member.isAgentSession) error(403, 'a person takes the address of a webhook; the agent acting for them may not');
	refuseUnlessTheCallerWrites(member);
	try {
		const given = await give({
			environment,
			appAddress: theAppAddressAnswering(environment, url),
			accountDirectory: member.record,
			companyID: member.companyID,
			requesterID: member.memberID
		});
		return json(given, { headers: { 'Cache-Control': 'no-store' } });
	} catch (refusal) {
		if (!(refusal instanceof Refusal)) throw refusal;
		const answered = answerOfRefusal(refusal);
		return json(answered.body, { status: answered.status });
	}
}
