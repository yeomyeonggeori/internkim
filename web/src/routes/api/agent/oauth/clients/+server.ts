import { json } from '@sveltejs/kit';
import { callingAgent, environmentOf } from '$lib/server/agent-request';
import { publishedOAuthClientOf, sharedOAuthClientsOf } from '$lib/server/shared-oauth-client';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOf(platform);
	await callingAgent(request, environment);
	return json({ clients: sharedOAuthClientsOf(environment).map(publishedOAuthClientOf) });
};
