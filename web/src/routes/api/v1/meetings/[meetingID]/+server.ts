import { json } from '@sveltejs/kit';
import { environmentOf } from '$lib/server/agent-request';
import { callingMember } from '$lib/server/member-request';
import { readMeeting } from '$lib/server/meetings/meetings';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, params, platform }) => {
	const member = await callingMember(request, environmentOf(platform));
	return json(await readMeeting(member, params.meetingID));
};
