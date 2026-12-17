import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { environmentOf } from '$lib/server/agent-request';
import { callingMember } from '$lib/server/member-request';
import { colleaguePictureAddress } from '$lib/server/member-picture-url';
import type { RequestHandler } from './$types';

const noPicture = 'nobody in your company with this id has a picture';

export const GET: RequestHandler = async ({ request, platform, params }) => {
	if (!z.guid().safeParse(params.personID).success) error(404, noPicture);
	const member = await callingMember(request, environmentOf(platform));
	const address = await colleaguePictureAddress(member.caller, member.companyID, params.personID);
	if (!address) error(404, noPicture);
	return new Response(null, { status: 302, headers: { Location: address, 'Cache-Control': 'no-store' } });
};
