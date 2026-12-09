import { error, json } from '@sveltejs/kit';
import { bearerTokenOf, environmentOfPlatform } from '$lib/server/agent-request';
import { boxKeyOfAssertion, takeTheCompanyIfItsHolderStopped } from '$lib/server/box';
import { planeCredentialsOf } from '$lib/server/control-plane';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, platform }) => {
	const plane = planeCredentialsOf(environmentOfPlatform(platform?.env));
	if (!plane) error(500, 'the central plane is not configured');

	const publicKey = await boxKeyOfAssertion(bearerTokenOf(request));
	if (!publicKey) error(401, 'a box asks for the company with an assertion signed by its key');

	return json(await takeTheCompanyIfItsHolderStopped(plane, publicKey), { headers: { 'Cache-Control': 'no-store' } });
};
