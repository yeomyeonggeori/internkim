import { environmentOf } from '$lib/server/agent-request';
import { callingMember, refuseUnlessTheCallerWrites } from '$lib/server/member-request';
import { addTracks, announceMeetingChanged, tracksRequestSchema } from '$lib/server/meetings/meetings';
import { bodyAs, sfuAnswerResponse } from '$lib/server/meetings/meeting-request';
import { sfuAppOf } from '$lib/server/meetings/realtime-sfu';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params, platform }) => {
	const environment = environmentOf(platform);
	const member = await callingMember(request, environment);
	refuseUnlessTheCallerWrites(member);
	const app = sfuAppOf(environment);
	const tracks = await bodyAs(request, tracksRequestSchema);
	const answer = await addTracks(member, params.meetingID, params.attendeeID, tracks, app);
	const isPublishing = tracks.tracks.some((track) => track.location === 'local');
	if (answer.status < 300 && isPublishing) await announceMeetingChanged(environment, member);
	return sfuAnswerResponse(answer);
};
