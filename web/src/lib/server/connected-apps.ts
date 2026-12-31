import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { hostOf } from '$lib/consent-return';
import { unchosenConnectedAppPermission, type PublicAPIPermission } from '$lib/public-api-permission';
import { connectedAppPermissionsOf, forgetConnectedAppPermission, type MemberCredentials } from './control-plane';
import { ServiceUnanswered } from './public-api/refusal';

export type ConnectedApp = { clientID: string; name: string; grantedAt: string; permission: PublicAPIPermission };

export type AppHolder = { plane: MemberCredentials; accessToken: string; record: SupabaseClient; memberID: string };

const grantsSchema = z.array(
	z.object({
		client: z.object({ id: z.string(), name: z.string().optional(), uri: z.string().optional() }),
		granted_at: z.string()
	})
);

async function askForGrants(holder: AppHolder, method: 'GET' | 'DELETE', clientID?: string): Promise<Response> {
	const address = new URL('/auth/v1/user/oauth/grants', holder.plane.projectURL);
	if (clientID !== undefined) address.searchParams.set('client_id', clientID);
	const response = await fetch(address, {
		method,
		headers: { apikey: holder.plane.publishableKey, Authorization: `Bearer ${holder.accessToken}` }
	});
	if (!response.ok) {
		throw new ServiceUnanswered(`the sign-in server answered ${response.status} about the connected apps: ${await response.text()}`);
	}
	return response;
}

export async function connectedAppsOf(holder: AppHolder): Promise<ConnectedApp[]> {
	const [answered, permissions] = await Promise.all([
		askForGrants(holder, 'GET'),
		connectedAppPermissionsOf(holder.record, holder.memberID)
	]);
	return grantsSchema.parse(await answered.json()).map(({ client, granted_at }) => ({
		clientID: client.id,
		name: client.name || hostOf(client.uri ?? ''),
		grantedAt: granted_at,
		permission: permissions[client.id] ?? unchosenConnectedAppPermission
	}));
}

export async function disconnectApp(holder: AppHolder, clientID: string): Promise<void> {
	await forgetConnectedAppPermission(holder.record, holder.memberID, clientID);
	await askForGrants(holder, 'DELETE', clientID);
}
