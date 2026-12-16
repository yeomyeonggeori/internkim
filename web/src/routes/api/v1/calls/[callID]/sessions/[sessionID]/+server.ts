import { environmentOf } from '$lib/server/agent-request';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import { keepPresent, leaveCall, participantStateSchema } from '$lib/server/calls/calls';
import { bodyAs } from '$lib/server/calls/call-request';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ request, params, platform }) => {
	const member = await callingMember(request, environmentOf(platform));
	refuseUnlessTheCallerWrites(member);
	await keepPresent(member, params.callID, params.sessionID, await bodyAs(request, participantStateSchema));
	return new Response(null, { status: 204 });
};

export const DELETE: RequestHandler = async ({ request, params, platform }) => {
	const member = await callingMember(request, environmentOf(platform));
	refuseUnlessTheCallerWrites(member);
	await leaveCall(member, params.callID, params.sessionID);
	return new Response(null, { status: 204 });
};
