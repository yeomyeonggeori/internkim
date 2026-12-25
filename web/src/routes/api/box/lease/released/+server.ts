import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { bearerTokenOf, environmentOfPlatform } from '$lib/server/agent-request';
import { boxKeyOfAssertion, releaseTheCompany } from '$lib/server/box';
import { planeCredentialsOf } from '$lib/server/control-plane';
import type { RequestHandler } from './$types';

const releasedLeaseSchema = z.object({ epoch: z.number().int().min(1) }).strict();

export const POST: RequestHandler = async ({ request, platform }) => {
	const plane = planeCredentialsOf(environmentOfPlatform(platform?.env));
	if (!plane) error(500, 'the central plane is not configured');

	const publicKey = await boxKeyOfAssertion(bearerTokenOf(request));
	if (!publicKey) error(401, 'a box releases the company with an assertion signed by its key');

	const released = releasedLeaseSchema.safeParse(await request.json().catch(() => null));
	if (!released.success) error(400, 'name the epoch of the lease this box holds as epoch');

	return json({ isReleased: await releaseTheCompany(plane, publicKey, released.data.epoch) }, { headers: { 'Cache-Control': 'no-store' } });
};
