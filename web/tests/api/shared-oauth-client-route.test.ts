import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { createMockFetch } from '../unit/test-fetch';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { GET: readClients } = await import('../../src/routes/api/agent/oauth/clients/+server');
const { POST: askForAToken } = await import('../../src/routes/api/agent/oauth/token/+server');
const { POST: askForARevocation } = await import('../../src/routes/api/agent/oauth/revoke/+server');

type HostRoute = (event: { request: Request; platform: unknown }) => Promise<Response>;

const clientsRoute: HostRoute = async (event) => readClients(event as unknown as Parameters<typeof readClients>[0]);
const tokenRoute: HostRoute = async (event) => askForAToken(event as unknown as Parameters<typeof askForAToken>[0]);
const revocationRoute: HostRoute = async (event) => askForARevocation(event as unknown as Parameters<typeof askForARevocation>[0]);

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `shared-oauth-${Date.now()}`;
const provider = 'https://accounts.example.test';
const sharedClient = {
	clientID: 'shared-client.example.test',
	clientSecret: 'illustrative secret/+',
	tokenEndpoint: `${provider}/token`,
	revocationEndpoint: `${provider}/revoke`
};
const sharingDeployment = { SHARED_OAUTH_CLIENTS: JSON.stringify([sharedClient]) };
const renewal = { grant_type: 'refresh_token', refresh_token: 'refresh-of-a-person', client_id: sharedClient.clientID };

type HeardByTheProvider = { url: string; authorization: string; parameters: Record<string, string> };
type Asked = { bearer?: string; environment?: Record<string, string>; parameters?: Record<string, string> };

let companyID = '';
let hostSession = '';

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Shared OAuth Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	hostSession = (await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, companyID)).session.accessToken;
}, networkHookTimeout);

afterAll(async () => {
	if (companyID) await client.from('company').delete().eq('id', companyID);
}, networkHookTimeout);

async function ask(route: HostRoute, { bearer = hostSession, environment = sharingDeployment, parameters }: Asked = {}) {
	const request = new Request('https://intern.example.test/api/agent/oauth', {
		method: parameters ? 'POST' : 'GET',
		headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
		...(parameters ? { body: new URLSearchParams(parameters) } : {})
	});
	try {
		const response = await route({ request, platform: { env: environment } });
		return { status: response.status, body: (await response.json()) as unknown, cacheControl: response.headers.get('cache-control') };
	} catch (thrown) {
		const refusal = thrown as { status?: number; body?: unknown };
		if (typeof refusal.status !== 'number') throw thrown;
		return { status: refusal.status, body: refusal.body, cacheControl: null };
	}
}

async function askWithTheProviderAnswering(route: HostRoute, asked: Asked, status = 200, answer: unknown = {}) {
	const heard: HeardByTheProvider[] = [];
	const originalFetch = globalThis.fetch;
	globalThis.fetch = createMockFetch(async (input, options) => {
		const request = new Request(input, options);
		if (!request.url.startsWith(provider)) return originalFetch(input, options);
		heard.push({
			url: request.url,
			authorization: request.headers.get('authorization') ?? '',
			parameters: Object.fromEntries(new URLSearchParams(await request.text()))
		});
		return Response.json(answer, { status });
	});
	try {
		return { ...(await ask(route, asked)), heard };
	} finally {
		globalThis.fetch = originalFetch;
	}
}

describe('the OAuth clients every company shares', () => {
	test('are told to a host by ID and endpoint, never with their secret', async () => {
		const answered = await ask(clientsRoute);

		expect(answered.status).toBe(200);
		expect(answered.body).toEqual({
			clients: [
				{ clientID: sharedClient.clientID, tokenEndpoint: sharedClient.tokenEndpoint, revocationEndpoint: sharedClient.revocationEndpoint }
			]
		});
	});

	test('are none on a deployment that holds none', async () => {
		expect((await ask(clientsRoute, { environment: {} })).body).toEqual({ clients: [] });
	});

	test('are told to nobody without a company computer credential', async () => {
		expect((await ask(clientsRoute, { bearer: '' })).status).toBe(401);
	});
});

describe('a token request a host sends through the shared client', () => {
	test('reaches the endpoint kept with the client, with the secret and nothing else the host wrote', async () => {
		const token = { access_token: 'access-of-a-person', expires_in: 3599, token_type: 'Bearer' };

		const answered = await askWithTheProviderAnswering(
			tokenRoute,
			{ parameters: { ...renewal, tokenEndpoint: 'https://elsewhere.example.test/token', scope: 'everything' } },
			200,
			token
		);

		expect(answered).toMatchObject({ status: 200, body: token, cacheControl: 'no-store' });
		expect(answered.heard).toEqual([
			{
				url: sharedClient.tokenEndpoint,
				authorization: `Basic ${btoa('shared-client.example.test:illustrative+secret%2F%2B')}`,
				parameters: { grant_type: 'refresh_token', refresh_token: 'refresh-of-a-person' }
			}
		]);
	});

	test('is answered with the refusal the provider gave', async () => {
		const answered = await askWithTheProviderAnswering(tokenRoute, { parameters: renewal }, 400, { error: 'invalid_grant' });

		expect(answered).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
	});

	test('exchanges a code only with the verifier that proves who asked for it', async () => {
		const code = { grant_type: 'authorization_code', code: 'a-code', redirect_uri: 'https://intern.example.test/oauth/callback', client_id: sharedClient.clientID };

		const unproven = await askWithTheProviderAnswering(tokenRoute, { parameters: code });
		const proven = await askWithTheProviderAnswering(tokenRoute, { parameters: { ...code, code_verifier: 'the-verifier' } });

		expect(unproven).toMatchObject({ status: 400, body: { error: 'invalid_request' }, heard: [] });
		expect(proven.heard.map(({ parameters }) => parameters)).toEqual([
			{ grant_type: 'authorization_code', code: 'a-code', redirect_uri: 'https://intern.example.test/oauth/callback', code_verifier: 'the-verifier' }
		]);
	});

	test.each([
		['a client nobody shares', { parameters: { ...renewal, client_id: 'another-client' } }, 400],
		['a grant that is neither a code nor a refresh token', { parameters: { ...renewal, grant_type: 'client_credentials' } }, 400],
		['no company computer credential', { parameters: renewal, bearer: '' }, 401],
		['a deployment that shares none', { parameters: renewal, environment: {} }, 400]
	])('never reaches the provider with %s', async (_, asked, status) => {
		const answered = await askWithTheProviderAnswering(tokenRoute, asked);

		expect(answered.status).toBe(status);
		expect(answered.heard).toEqual([]);
	});
});

test('a host revokes a token through the shared client at the endpoint kept with it', async () => {
	const answered = await askWithTheProviderAnswering(revocationRoute, {
		parameters: { token: 'refresh-of-a-person', token_type_hint: 'refresh_token', client_id: sharedClient.clientID }
	});

	expect(answered.status).toBe(200);
	expect(answered.heard).toMatchObject([
		{ url: sharedClient.revocationEndpoint, parameters: { token: 'refresh-of-a-person', token_type_hint: 'refresh_token' } }
	]);
});

test('a list that is no list of clients is said to be one without repeating what it holds', async () => {
	const unreadable = { SHARED_OAUTH_CLIENTS: JSON.stringify([{ ...sharedClient, tokenEndpoint: 'http://plain.example.test/token' }]) };

	const failure = await ask(clientsRoute, { environment: unreadable }).catch((thrown: unknown) => String(thrown));

	expect(failure).toContain('SHARED_OAUTH_CLIENTS is no list of OAuth clients');
	expect(failure).not.toContain(sharedClient.clientSecret);
});
