import { json } from '@sveltejs/kit';
import { callingAgent, environmentOf } from './agent-request';
import { sharedOAuthClientsOf, type SharedOAuthClient } from './shared-oauth-client';

type HostRequest = { request: Request; platform: App.Platform | undefined };

type CarriedRequest = { endpoint: string; parameters: URLSearchParams };

const parametersByGrantType = new Map([
	['authorization_code', ['grant_type', 'code', 'code_verifier', 'redirect_uri']],
	['refresh_token', ['grant_type', 'refresh_token']]
]);

const revocationParameters = ['token', 'token_type_hint'];

export function carryTokenRequest(event: HostRequest): Promise<Response> {
	return carryForTheHost(event, (client, asked) => {
		const names = parametersByGrantType.get(asked.get('grant_type') ?? '');
		if (!names) return oauthRefusal(400, 'unsupported_grant_type');
		const parameters = parametersNamed(names, asked);
		if (parameters.size < names.length) return oauthRefusal(400, 'invalid_request');
		return { endpoint: client.tokenEndpoint, parameters };
	});
}

export function carryRevocation(event: HostRequest): Promise<Response> {
	return carryForTheHost(event, (client, asked) => {
		if (!client.revocationEndpoint || !asked.get('token')) return oauthRefusal(400, 'invalid_request');
		return { endpoint: client.revocationEndpoint, parameters: parametersNamed(revocationParameters, asked) };
	});
}

async function carryForTheHost(
	{ request, platform }: HostRequest,
	carriedOf: (client: SharedOAuthClient, asked: URLSearchParams) => CarriedRequest | Response
): Promise<Response> {
	const environment = environmentOf(platform);
	await callingAgent(request, environment);
	const asked = new URLSearchParams(await request.text());
	const client = sharedOAuthClientsOf(environment).find(({ clientID }) => clientID === asked.get('client_id'));
	if (!client) return oauthRefusal(400, 'invalid_client');
	const carried = carriedOf(client, asked);
	return carried instanceof Response ? carried : answerOf(client, carried);
}

async function answerOf(client: SharedOAuthClient, { endpoint, parameters }: CarriedRequest): Promise<Response> {
	const answered = await fetch(endpoint, {
		method: 'POST',
		redirect: 'manual',
		headers: { Authorization: basicCredentialsOf(client), Accept: 'application/json' },
		body: parameters
	});
	return new Response(await answered.text(), {
		status: answered.status,
		headers: { 'Content-Type': answered.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-store' }
	});
}

function parametersNamed(names: string[], asked: URLSearchParams): URLSearchParams {
	return new URLSearchParams([...asked].filter(([name, value]) => names.includes(name) && value !== ''));
}

function basicCredentialsOf({ clientID, clientSecret }: SharedOAuthClient): string {
	// RFC 6749 section 2.3.1: the client ID and secret are form-encoded before they are joined for Basic.
	return `Basic ${btoa(`${formEncoded(clientID)}:${formEncoded(clientSecret)}`)}`;
}

function formEncoded(value: string): string {
	return new URLSearchParams([['', value]]).toString().slice(1);
}

function oauthRefusal(status: number, code: string): Response {
	return json({ error: code }, { status, headers: { 'Cache-Control': 'no-store' } });
}
