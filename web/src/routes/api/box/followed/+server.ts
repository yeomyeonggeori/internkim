import { error } from '@sveltejs/kit';
import { boxFollowedReportSchema } from '$lib/company/box';
import { bearerTokenOf, environmentOfPlatform } from '$lib/server/agent-request';
import { boxKeyOfAssertion, boxOfPublicKey, noteBoxFollowed } from '$lib/server/box';
import { controlPlane, planeCredentialsOf } from '$lib/server/control-plane';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOfPlatform(platform?.env);
	const plane = planeCredentialsOf(environment);
	if (!plane) error(500, 'the central plane is not configured');

	const publicKey = await boxKeyOfAssertion(bearerTokenOf(request));
	if (!publicKey) error(401, 'how far a box followed the log is reported with an assertion signed by the box key');

	const client = controlPlane(plane);
	const box = await boxOfPublicKey(client, publicKey);
	if (!box) error(404, 'this box belongs to no company yet');

	const reported = boxFollowedReportSchema.safeParse(await request.json().catch(() => null));
	if (!reported.success) error(400, 'report the store time of the newest piece of the log listed before the round that applied it');

	await noteBoxFollowed(client, box, reported.data.followedThrough);
	return new Response(null, { status: 204 });
};
