import { json } from '@sveltejs/kit';
import { environmentOf } from '$lib/server/agent-request';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import { announceMeetingChanged, joinMeeting } from '$lib/server/meetings/meetings';
import { sfuAppOf } from '$lib/server/meetings/realtime-sfu';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params, platform }) => {
	const environment = environmentOf(platform);
	const member = await callingMember(request, environment);
	refuseUnlessTheCallerWrites(member);
	const app = sfuAppOf(environment);
	const joined = await joinMeeting(member, params.meetingID, app);
	await announceMeetingChanged(environment, member);
	return json(joined, { status: 201 });
};
