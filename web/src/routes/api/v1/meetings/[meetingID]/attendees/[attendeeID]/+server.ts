import { environmentOf } from '$lib/server/agent-request';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import { keepPresent, leaveMeeting, attendanceStateSchema } from '$lib/server/meetings/meetings';
import { bodyAs } from '$lib/server/meetings/meeting-request';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ request, params, platform }) => {
	const member = await callingMember(request, environmentOf(platform));
	refuseUnlessTheCallerWrites(member);
	await keepPresent(member, params.meetingID, params.attendeeID, await bodyAs(request, attendanceStateSchema));
	return new Response(null, { status: 204 });
};

export const DELETE: RequestHandler = async ({ request, params, platform }) => {
	const member = await callingMember(request, environmentOf(platform));
	refuseUnlessTheCallerWrites(member);
	await leaveMeeting(member, params.meetingID, params.attendeeID);
	return new Response(null, { status: 204 });
};
