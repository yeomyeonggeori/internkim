import { json } from '@sveltejs/kit';
import { environmentOf } from '$lib/server/agent-request';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import { joinMeeting } from '$lib/server/meetings/meetings';
import { sfuAppOf } from '$lib/server/meetings/realtime-sfu';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params, platform }) => {
	const member = await callingMember(request, environmentOf(platform));
	refuseUnlessTheCallerWrites(member);
	const app = sfuAppOf(environmentOf(platform));
	return json(await joinMeeting(member, params.meetingID, app), { status: 201 });
};
