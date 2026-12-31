import type { OAuthAuthorizationDetails } from '@supabase/supabase-js';
import { invokeTool, memberAccessToken } from '$lib/public-api-call';
import type { PublicAPIPermission } from '$lib/public-api-permission';
import { everyPageOf } from '$lib/record/every-page';
import { supabase } from '$lib/supabase';

export type ConsentRequest =
	| { kind: 'asking'; details: OAuthAuthorizationDetails }
	| { kind: 'decided'; redirectURL: string }
	| { kind: 'unreadable' };

export async function consentRequestOf(authorizationID: string): Promise<ConsentRequest> {
	const { data, error } = await supabase().auth.oauth.getAuthorizationDetails(authorizationID);
	if (error) return { kind: 'unreadable' };
	if ('authorization_id' in data) return { kind: 'asking', details: data };
	return { kind: 'decided', redirectURL: data.redirect_url };
}

export async function chooseConnectedAppPermission(clientID: string, permission: PublicAPIPermission): Promise<void> {
	const response = await fetch('/api/member/connected-app', {
		method: 'PUT',
		headers: { Authorization: `Bearer ${await memberAccessToken()}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ clientID, permission })
	});
	if (!response.ok) throw new Error((await response.text()).trim() || `the app setting answered ${response.status}`);
}

export async function allowConnection(
	authorizationID: string,
	clientID: string,
	permission: PublicAPIPermission
): Promise<string> {
	await chooseConnectedAppPermission(clientID, permission);
	return answerConsent(authorizationID, true);
}

export async function answerConsent(authorizationID: string, isApproved: boolean): Promise<string> {
	const oauth = supabase().auth.oauth;
	const options = { skipBrowserRedirect: true };
	const { data, error } = isApproved
		? await oauth.approveAuthorization(authorizationID, options)
		: await oauth.denyAuthorization(authorizationID, options);
	if (error) throw new Error(error.message);
	return data.redirect_url;
}

export type ConnectedApp = { clientID: string; name: string; grantedAt: string; permission: PublicAPIPermission };

export async function connectedApps(): Promise<ConnectedApp[]> {
	const pages = await everyPageOf<{ apps: ConnectedApp[]; nextCursor?: string }>('person_connected_app_list', {});
	return pages.flatMap((page) => page.apps);
}

export async function disconnectApp(clientID: string): Promise<void> {
	await invokeTool('person_connected_app_delete', { appHint: clientID });
}
