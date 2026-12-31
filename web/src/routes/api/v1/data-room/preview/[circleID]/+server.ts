import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { environmentOf } from '$lib/server/agent-request';
import { callingMember } from '$lib/server/member-request';
import { controlPlane } from '$lib/server/control-plane';
import { documentFileResponse } from '$lib/server/data-room-file';
import { dataRoomPlane } from '$lib/server/data-room-link-request';
import { categoriesTheCircleShows, circleMayDownload, previewedRoom } from '$lib/server/data-room-preview';
import type { RequestHandler } from './$types';

const circleIDSchema = z.string().min(1).max(64);

export const GET: RequestHandler = async ({ request, platform, params, url }) => {
	const { circleID } = params;
	if (!circleIDSchema.safeParse(circleID).success) error(404, 'circle not found');
	const environment = environmentOf(platform);
	const { caller, companyID, email } = await callingMember(request, environment);
	const categoryCodes = await categoriesTheCircleShows(caller, companyID, circleID);
	if (!categoryCodes) error(403, 'this circle reads more than you may share');
	const canDownload = url.searchParams.get('canDownload') === '1' && (await circleMayDownload(caller, companyID, circleID));
	const documentID = url.searchParams.get('documentID');
	if (documentID) {
		return documentFileResponse(
			{ caller, companyID, url, categoryCodes, viewer: `Preview ${email}`, mayDownload: canDownload },
			documentID
		);
	}
	const service = controlPlane(dataRoomPlane(environment));
	return json(await previewedRoom({ caller, service, companyID, circleID, categoryCodes, canDownload }), {
		headers: { 'Cache-Control': 'no-store' }
	});
};
