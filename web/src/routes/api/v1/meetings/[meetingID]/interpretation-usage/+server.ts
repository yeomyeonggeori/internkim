import { json } from '@sveltejs/kit';
import { environmentOf } from '$lib/server/agent-request';
import { chargeForInterpretation } from '$lib/server/interpretation/interpretation-usage';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params, platform }) => {
	const environment = environmentOf(platform);
	const member = await callingMember(request, environment);
	refuseUnlessTheCallerWrites(member);
	const chargedCredits = await chargeForInterpretation(member, environment, params.meetingID, await request.json().catch(() => null));
	return json({ chargedCredits });
};
