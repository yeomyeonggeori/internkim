import { environmentOf } from '$lib/server/agent-request';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import { renegotiate, renegotiationSchema } from '$lib/server/calls/calls';
import { bodyAs, sfuAnswerResponse } from '$lib/server/calls/call-request';
import { sfuAppOf } from '$lib/server/calls/realtime-sfu';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ request, params, platform }) => {
	const member = await callingMember(request, environmentOf(platform));
	refuseUnlessTheCallerWrites(member);
	const app = sfuAppOf(environmentOf(platform));
	const { sessionDescription } = await bodyAs(request, renegotiationSchema);
	return sfuAnswerResponse(await renegotiate(member, params.callID, params.sessionID, sessionDescription, app));
};
