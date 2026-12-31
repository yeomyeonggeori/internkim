import { error, json } from '@sveltejs/kit';
import { publicAPIPermissionOf } from '$lib/public-api-permission';
import { environmentOf } from '$lib/server/agent-request';
import { keepConnectedAppPermission, planeCredentialsOf } from '$lib/server/control-plane';
import { callingMember, signedInAccessTokenOf } from '$lib/server/member-request';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ request, platform }) => {
	const environment = environmentOf(platform);
	const plane = planeCredentialsOf(environment);
	if (!plane) error(500, 'the central plane is not configured');
	await signedInAccessTokenOf(request, plane);
	const member = await callingMember(request, environment);

	const asked = (await request.json().catch(() => null)) as { clientID?: unknown; permission?: unknown } | null;
	const clientID = typeof asked?.clientID === 'string' ? asked.clientID.trim() : '';
	if (!clientID) error(400, 'name the app by its client id');
	const permission = publicAPIPermissionOf(asked?.permission);
	if (!permission) error(400, 'a connected app reads, writes or deletes');

	await keepConnectedAppPermission(member.record, member.memberID, clientID, permission);
	return json({ clientID, permission });
};
