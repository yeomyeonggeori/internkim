import { json } from '@sveltejs/kit';
import { environmentOf } from '$lib/server/agent-request';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import { joinCall } from '$lib/server/calls/calls';
import { sfuAppOf } from '$lib/server/calls/realtime-sfu';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params, platform }) => {
	const member = await callingMember(request, environmentOf(platform));
	refuseUnlessTheCallerWrites(member);
	const app = sfuAppOf(environmentOf(platform));
	return json(await joinCall(member, params.callID, app), { status: 201 });
};
