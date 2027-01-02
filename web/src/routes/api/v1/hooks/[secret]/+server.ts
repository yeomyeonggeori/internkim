import type { RequestHandler } from './$types';
import { text } from '@sveltejs/kit';
import { environmentOf } from '$lib/server/agent-request';
import { postTakenFromOutside } from '$lib/server/channel-webhook/take-a-post';
import { controlPlane, planeCredentialsOf } from '$lib/server/control-plane';

export const POST: RequestHandler = async ({ request, params, platform }) => {
	const environment = environmentOf(platform);
	const credentials = planeCredentialsOf(environment);
	if (!credentials) return text('not_configured', { status: 503 });
	const { status, body, retryAfterSecond } = await postTakenFromOutside(
		{ environment, record: controlPlane(credentials) },
		params.secret,
		request
	);
	return text(body, { status, headers: retryAfterSecond === undefined ? {} : { 'Retry-After': String(retryAfterSecond) } });
};
