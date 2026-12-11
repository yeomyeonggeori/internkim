import { env } from '$env/dynamic/private';
import { error, json } from '@sveltejs/kit';
import { HostRefused, planeCredentialsOf, sessionForPlatformIdentity } from '$lib/server/control-plane';
import type { RequestHandler } from './$types';

type SessionRequest = { kind?: unknown; externalID?: unknown };

export const POST: RequestHandler = async ({ request, platform }) => {
	const plane = planeCredentialsOf({ ...env, ...((platform?.env ?? {}) as Record<string, string | undefined>) });
	if (!plane) error(500, 'the control plane is not configured');

	const authorization = request.headers.get('authorization') ?? '';
	const apiKey = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
	if (!apiKey) error(401, 'no agent key');

	const body = (await request.json().catch(() => ({}))) as SessionRequest;
	const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
	const externalID = typeof body.externalID === 'string' ? body.externalID.trim() : '';
	if (!kind || !externalID) error(400, 'kind and externalID are required');

	try {
		const session = await sessionForPlatformIdentity(plane, apiKey, kind, externalID);
		return json(session);
	} catch (refusal) {
		if (refusal instanceof HostRefused) error(refusal.status, refusal.message);
		error(403, 'refused');
	}
};
