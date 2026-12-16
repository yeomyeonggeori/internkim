import { environmentOf } from '$lib/server/agent-request';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import { addTracks, tracksRequestSchema } from '$lib/server/meetings/meetings';
import { bodyAs, sfuAnswerResponse } from '$lib/server/meetings/meeting-request';
import { sfuAppOf } from '$lib/server/meetings/realtime-sfu';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params, platform }) => {
	const member = await callingMember(request, environmentOf(platform));
	refuseUnlessTheCallerWrites(member);
	const app = sfuAppOf(environmentOf(platform));
	const tracks = await bodyAs(request, tracksRequestSchema);
	return sfuAnswerResponse(await addTracks(member, params.meetingID, params.attendeeID, tracks, app));
};
