import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type {
	OAuthClientInformationMixed,
	OAuthClientMetadata,
	OAuthTokens
} from '@modelcontextprotocol/sdk/shared/auth.js';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { newUploadPath } from '../../src/lib/file-store/address';
import { addMember, asMember, controlPlane, issuePersonalAccessToken, provisionCompany } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { POST: reachMCP } = await import('../../src/routes/api/v1/mcp/+server');
const { POST: reachReadOnlyMCP } = await import('../../src/routes/api/v1/mcp/read-only/+server');
const { GET: readResourceMetadata } = await import(
	'../../src/routes/.well-known/oauth-protected-resource/[...resource]/+server'
);
const { PUT: chooseConnectedAppPermission } = await import('../../src/routes/api/member/connected-app/+server');
const { POST: mintToken } = await import('../../src/routes/api/v1/token/+server');
const { fallback: reachTheAPI } = await import('../../src/routes/api/v1/[...path]/+server');

const networkHookTimeout = 60_000;
const record = controlPlane({ projectURL, serviceRoleKey });
const slug = `mcp-authorization-${Date.now()}`;
const memberEmail = `${slug}-member@example.test`;
const memberPassword = `${slug}-password`;
const planeOrigin = 'https://api.example.test';
const toolServer = new URL(`${planeOrigin}/v1/mcp`);
const readOnlyServer = new URL(`${toolServer.href}/read-only`);

let companyID = '';
let memberID = '';
const registeredClientIDs: string[] = [];

beforeAll(async () => {
	const provisioned = await provisionCompany(
		record,
		{ name: 'MCP Authorization Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;

	memberID = await addMember(record, companyID, memberEmail);
	const { data: account } = await record.auth.admin.createUser({
		email: memberEmail,
		password: memberPassword,
		email_confirm: true
	});
	await record.from('member').update({ user_id: account.user?.id, status: 'active' }).eq('id', memberID);
}, networkHookTimeout);

afterAll(async () => {
	for (const clientID of registeredClientIDs) await record.auth.admin.oauth.deleteClient(clientID);
	if (!companyID) return;
	const { data: members } = await record.from('member').select('user_id').eq('company_id', companyID);
	await record.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await record.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function answerOfRoute(reachRoute: () => Response | Promise<Response>): Promise<Response> {
	try {
		return await reachRoute();
	} catch (thrown) {
		const refusal = thrown as { status?: number; body?: unknown };
		if (typeof refusal.status !== 'number') throw thrown;
		return Response.json(refusal.body, { status: refusal.status });
	}
}

function reachingThePlane(url: string | URL | Request, options?: RequestInit): Promise<Response> {
	const request = new Request(url instanceof Request ? url : String(url), options);
	const address = new URL(request.url);
	if (address.origin !== planeOrigin) return fetch(request);
	const event = { request, url: address, params: {}, platform: undefined };
	if (address.pathname === readOnlyServer.pathname && request.method === 'POST') {
		return answerOfRoute(() => reachReadOnlyMCP(event as unknown as Parameters<typeof reachReadOnlyMCP>[0]));
	}
	if (address.pathname === toolServer.pathname && request.method === 'POST') {
		return answerOfRoute(() => reachMCP(event as unknown as Parameters<typeof reachMCP>[0]));
	}
	if (request.method === 'GET') {
		return answerOfRoute(() =>
			readResourceMetadata(event as unknown as Parameters<typeof readResourceMetadata>[0])
		);
	}
	return Promise.resolve(new Response(null, { status: 405 }));
}

class RememberingClient implements OAuthClientProvider {
	authorizationAddress: URL | null = null;
	private information: OAuthClientInformationMixed | undefined;
	private heldTokens: OAuthTokens | undefined;
	private verifier = '';

	get redirectUrl(): string {
		return 'http://127.0.0.1:33418/callback';
	}

	get clientMetadata(): OAuthClientMetadata {
		return {
			client_name: 'MCP authorization test',
			redirect_uris: [this.redirectUrl],
			grant_types: ['authorization_code', 'refresh_token'],
			response_types: ['code'],
			token_endpoint_auth_method: 'none'
		};
	}

	clientInformation() {
		return this.information;
	}

	saveClientInformation(information: OAuthClientInformationMixed) {
		this.information = information;
		registeredClientIDs.push(information.client_id);
	}

	tokens() {
		return this.heldTokens;
	}

	saveTokens(tokens: OAuthTokens) {
		this.heldTokens = tokens;
	}

	redirectToAuthorization(authorizationAddress: URL) {
		this.authorizationAddress = authorizationAddress;
	}

	saveCodeVerifier(verifier: string) {
		this.verifier = verifier;
	}

	codeVerifier() {
		return this.verifier;
	}
}

async function theMemberInTheirBrowser(email = memberEmail): Promise<SupabaseClient> {
	const browser = createClient(projectURL, publishableKey, { auth: { persistSession: false } });
	const signedIn = await browser.auth.signInWithPassword({ email, password: memberPassword });
	expect(signedIn.error).toBeNull();
	return browser;
}

async function consentAsTheMember(authorizationAddress: URL, email = memberEmail): Promise<string> {
	const toConsent = await fetch(authorizationAddress, { redirect: 'manual' });
	const consentPage = new URL(toConsent.headers.get('location') ?? '');
	expect(consentPage.pathname).toBe('/oauth/consent');

	const browser = await theMemberInTheirBrowser(email);
	const authorizationID = consentPage.searchParams.get('authorization_id') ?? '';
	const asked = await browser.auth.oauth.getAuthorizationDetails(authorizationID);
	expect(asked.error).toBeNull();
	const approved = await browser.auth.oauth.approveAuthorization(authorizationID, { skipBrowserRedirect: true });
	expect(approved.error).toBeNull();
	return new URL(approved.data?.redirect_url ?? '').searchParams.get('code') ?? '';
}

async function choosePermissionWith(bearer: string, clientID: string, permission: string): Promise<number> {
	const request = new Request(`${planeOrigin}/api/member/connected-app`, {
		method: 'PUT',
		headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ clientID, permission })
	});
	const event = { request, url: new URL(request.url), params: {}, platform: undefined };
	const answered = await answerOfRoute(() =>
		chooseConnectedAppPermission(event as unknown as Parameters<typeof chooseConnectedAppPermission>[0])
	);
	return answered.status;
}

type Reached = 'refused' | 'reached';

async function reachingPastTheAPI(appToken: string): Promise<{ read: Reached; written: Reached; uploaded: Reached }> {
	const direct = asMember({ projectURL, publishableKey }, appToken);
	const read = await direct.from('company').select('id');
	const written = await direct.rpc('member_timezone_set', { chosen: 'Asia/Tokyo' });
	const uploaded = await direct.storage.from('asset').upload(newUploadPath(companyID, await memberIDOf(memberEmail)), 'past the API');
	return {
		read: read.data?.length ? 'reached' : 'refused',
		written: written.error ? 'refused' : 'reached',
		uploaded: uploaded.error ? 'refused' : 'reached'
	};
}

async function memberIDOf(email: string): Promise<string> {
	const { data } = await record.from('member').select('id').eq('email', email).single<{ id: string }>();
	if (!data) throw new Error(`no member has ${email}`);
	return data.id;
}

async function toolNamesOf(provider: RememberingClient, address = toolServer): Promise<string[]> {
	const connected = new Client({ name: 'mcp-authorization-test', version: '1' });
	await connected.connect(new StreamableHTTPClientTransport(address, { authProvider: provider, fetch: reachingThePlane }));
	const { tools } = await connected.listTools();
	await connected.close();
	return tools.map((tool) => tool.name);
}

test('separates two real signed-in companies on ordinary read-only MCP queries', async () => {
	const otherEmail = `${slug}-other@example.test`;
	const other = await provisionCompany(record, {
		name: 'Second MCP Authorization Test', slug: slug + '-other', country: 'KR', locale: 'ko', timezone: 'Asia/Seoul'
	}, `${slug}-other-admin@example.test`);
	let otherAccountID = '';
	try {
		const memberID = await addMember(record, other.companyID, otherEmail);
		const auth = await record.auth.admin.createUser({ email: otherEmail, password: memberPassword, email_confirm: true });
		expect(auth.error).toBeNull();
		otherAccountID = auth.data.user?.id ?? '';
		expect(otherAccountID).toBeTruthy();
		const link = await record.from('member').update({ user_id: otherAccountID, status: 'active' }).eq('id', memberID);
		expect(link.error).toBeNull();
		const original = { company_id: companyID, period: '2025', basis: 'reported', value: 17 };
		const second = { ...original, company_id: other.companyID, value: 83 };
		const seeded = await record.from('company_metric').insert([
			{ ...original, metric: 'connectorSharedKey' }, { ...original, metric: 'connectorFirstOnly' },
			{ ...second, metric: 'connectorSharedKey' }, { ...second, metric: 'connectorSecondOnly' }
		]);
		expect(seeded.error).toBeNull();
		for (const [email, expected, own, foreign] of [
			[memberEmail, 17, 'connectorFirstOnly', 'connectorSecondOnly'],
			[otherEmail, 83, 'connectorSecondOnly', 'connectorFirstOnly']
		] as const) {
			const provider = new RememberingClient();
			const first = new Client({ name: 'read-only-qa', version: '1' });
			const transport = () => new StreamableHTTPClientTransport(readOnlyServer, { authProvider: provider, fetch: reachingThePlane });
			await expect(first.connect(transport())).rejects.toBeInstanceOf(UnauthorizedError);
			if (!provider.authorizationAddress) throw new Error('expected an OAuth consent URL');
			await transport().finishAuth(await consentAsTheMember(provider.authorizationAddress, email));
			const client = new Client({ name: 'read-only-qa', version: '1' });
			await client.connect(transport());
			try {
				for (const metric of ['connectorSharedKey', own, foreign]) {
					const reply = await client.callTool({ name: 'company_metric_list', arguments: { metric } });
					expect(reply.isError).not.toBe(true);
					expect(reply.structuredContent).toMatchObject({ result: metric === foreign
						? { count: 0, metrics: [] }
						: { count: 1, metrics: [expect.objectContaining({ metric, value: expected })] } });
				}
			} finally {
				await client.close();
			}
		}
	} finally {
		await record.from('company').delete().eq('id', other.companyID);
		if (otherAccountID) await record.auth.admin.deleteUser(otherAccountID);
	}
}, networkHookTimeout);

describe('an MCP client with no credential', () => {
	test('is challenged toward the metadata that names where to sign in', async () => {
		const answered = await reachingThePlane(toolServer, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
			body: '{}'
		});

		expect(answered.status).toBe(401);
		expect(answered.headers.get('www-authenticate')).toBe(
			`Bearer resource_metadata="${planeOrigin}/.well-known/oauth-protected-resource/v1/mcp"`
		);
	});

	test('reads metadata that names the tool server and the plane\'s own authorization server', async () => {
		const answered = await reachingThePlane(`${planeOrigin}/.well-known/oauth-protected-resource/v1/mcp`);
		const metadata = (await answered.json()) as { resource: string; authorization_servers: string[] };

		expect(metadata.resource).toBe(toolServer.href);
		expect(metadata.authorization_servers).toEqual([`${projectURL}/auth/v1`]);
	});

	test('finds no metadata for a path that is not a protected resource', async () => {
		const answered = await reachingThePlane(`${planeOrigin}/.well-known/oauth-protected-resource/v1/tools`);
		expect(answered.status).toBe(404);
	});

	test.each([toolServer, readOnlyServer])('signs the member in through consent, respects the resource permissions, and revokes access at %s', async (address) => {
		const provider = new RememberingClient();
		const unauthorized = new Client({ name: 'mcp-authorization-test', version: '1' });
		const refused = unauthorized.connect(
			new StreamableHTTPClientTransport(address, { authProvider: provider, fetch: reachingThePlane })
		);
		await expect(refused).rejects.toBeInstanceOf(UnauthorizedError);
		const authorizationAddress = provider.authorizationAddress;
		if (!authorizationAddress) throw new Error('the client was never sent to sign in');

		const finishing = new StreamableHTTPClientTransport(address, { authProvider: provider, fetch: reachingThePlane });
		await finishing.finishAuth(await consentAsTheMember(authorizationAddress));

		const readingTools = await toolNamesOf(provider, address);
		expect(readingTools).toContain('task_list');
		expect(readingTools).not.toContain('task_add');

		const clientID = provider.clientInformation()?.client_id ?? '';
		const appToken = provider.tokens()?.access_token ?? '';
		expect(await reachingPastTheAPI(appToken)).toEqual({ read: 'refused', written: 'refused', uploaded: 'refused' });
		expect(await choosePermissionWith(appToken, clientID, 'write')).toBe(403);
		expect(await toolNamesOf(provider, address)).not.toContain('task_add');

		const browser = await theMemberInTheirBrowser();
		const { data: memberSession } = await browser.auth.getSession();
		expect(await choosePermissionWith(memberSession.session?.access_token ?? '', clientID, 'administer')).toBe(400);
		expect(await choosePermissionWith(memberSession.session?.access_token ?? '', clientID, 'write')).toBe(200);
		const writingTools = await toolNamesOf(provider, address);
		if (address === readOnlyServer) expect(writingTools).toEqual(readingTools);
		else expect(writingTools).toContain('task_add');
		expect(writingTools).not.toContain('task_delete');

		expect(await choosePermissionWith(appToken, clientID, 'delete')).toBe(403);
		expect(await choosePermissionWith(memberSession.session?.access_token ?? '', clientID, 'delete')).toBe(200);
		const deletingTools = await toolNamesOf(provider, address);
		if (address === readOnlyServer) expect(deletingTools).toEqual(readingTools);
		else expect(deletingTools).toContain('message_delete');

		const disconnected = await browser.auth.oauth.revokeGrant({ clientId: provider.clientInformation()?.client_id ?? '' });
		expect(disconnected.error).toBeNull();
		const afterDisconnecting = new Client({ name: 'mcp-authorization-test', version: '1' });
		await expect(
			afterDisconnecting.connect(
				new StreamableHTTPClientTransport(address, { authProvider: provider, fetch: reachingThePlane })
			)
		).rejects.toBeInstanceOf(UnauthorizedError);
	}, networkHookTimeout);
});

async function connectedAppOf(address = toolServer): Promise<{ clientID: string; token: string }> {
	const provider = new RememberingClient();
	const transport = () => new StreamableHTTPClientTransport(address, { authProvider: provider, fetch: reachingThePlane });
	await expect(new Client({ name: 'mcp-authorization-test', version: '1' }).connect(transport())).rejects.toBeInstanceOf(UnauthorizedError);
	if (!provider.authorizationAddress) throw new Error('the client was never sent to sign in');
	await transport().finishAuth(await consentAsTheMember(provider.authorizationAddress));
	return { clientID: provider.clientInformation()?.client_id ?? '', token: provider.tokens()?.access_token ?? '' };
}

async function sessionOfTheMember(): Promise<string> {
	const { data } = await (await theMemberInTheirBrowser()).auth.getSession();
	return data.session?.access_token ?? '';
}

type Answered = { status: number; body: Record<string, unknown> };

async function posted(path: string, bearer: string, body: unknown, reachRoute: (event: unknown) => Response | Promise<Response>): Promise<Answered> {
	const request = new Request(`${planeOrigin}/api/v1${path}`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	const event = { request, url: new URL(request.url), params: { path: path.slice(1) }, platform: undefined };
	const answered = await answerOfRoute(() => reachRoute(event));
	return { status: answered.status, body: (await answered.json()) as Record<string, unknown> };
}

function invoke(name: string, bearer: string, input: Record<string, unknown> = {}): Promise<Answered> {
	return posted(`/tools/${name}/invoke`, bearer, { input }, (event) => reachTheAPI(event as Parameters<typeof reachTheAPI>[0]));
}

function tokenMadeWith(bearer: string, body: Record<string, unknown>): Promise<Answered> {
	return posted('/token', bearer, body, (event) => mintToken(event as Parameters<typeof mintToken>[0]));
}

function personalAccessTokenOf(answered: Answered): string {
	expect(answered.status).toBe(200);
	return String(answered.body.token);
}

describe('a token a connected app makes', () => {
	test('may do no more than the app, and ends with the connection while the member\'s own stays', async () => {
		const session = await sessionOfTheMember();
		const ownToken = await issuePersonalAccessToken(record, memberID, 'my own', 'write');
		const app = await connectedAppOf();
		expect((await tokenMadeWith(app.token, { name: 'unchosen', permission: 'read' })).status).toBe(403);

		expect(await choosePermissionWith(session, app.clientID, 'write')).toBe(200);
		expect((await tokenMadeWith(app.token, { name: 'deleting', permission: 'delete' })).status).toBe(403);
		const made = personalAccessTokenOf(await tokenMadeWith(app.token, { name: 'made by the app', permission: 'write', expiresInDays: 365 }));
		const madeByIt = personalAccessTokenOf(await tokenMadeWith(made, { name: 'made by its token', permission: 'read', expiresInDays: 365 }));
		expect((await invoke('person_time_zone_update', made, { timeZone: 'Asia/Seoul' })).status).toBe(200);
		expect((await invoke('person_list', madeByIt)).status).toBe(200);

		const listed = (await invoke('person_token_list', session)).body.result as { tokens: { tokenName: string; madeThroughClientID: string | null }[] };
		expect(Object.fromEntries(listed.tokens.map((token) => [token.tokenName, token.madeThroughClientID]))).toEqual({
			'made by its token': app.clientID,
			'made by the app': app.clientID,
			'my own': null
		});

		expect(await choosePermissionWith(session, app.clientID, 'read')).toBe(200);
		expect((await invoke('person_time_zone_update', made, { timeZone: 'Asia/Seoul' })).status).toBe(403);
		expect((await invoke('person_list', made)).status).toBe(200);

		const disconnected = await invoke('person_connected_app_delete', session, { appHint: app.clientID });
		expect(disconnected.body.result).toEqual({ clientID: app.clientID, name: 'MCP authorization test' });
		for (const ended of [app.token, made, madeByIt]) expect((await invoke('person_list', ended)).status).toBe(401);
		expect((await invoke('person_list', ownToken)).status).toBe(200);
	}, networkHookTimeout);
});

describe('the apps a member connected', () => {
	test('are listed to the member and to an app of theirs, which disconnects one only when it may delete', async () => {
		const session = await sessionOfTheMember();
		const [coding, reporting] = [await connectedAppOf(), await connectedAppOf()];
		expect(await choosePermissionWith(session, coding.clientID, 'write')).toBe(200);

		const listed = (await invoke('person_connected_app_list', coding.token)).body.result as { apps: { clientID: string; permission: string }[] };
		const permissions = Object.fromEntries(listed.apps.map((app) => [app.clientID, app.permission]));
		expect(permissions).toMatchObject({ [coding.clientID]: 'write', [reporting.clientID]: 'read' });

		const byName = await invoke('person_connected_app_delete', session, { appHint: 'MCP authorization test' });
		expect(byName).toMatchObject({ status: 409, body: { errorCode: 'interaction_required' } });

		expect((await invoke('person_connected_app_delete', coding.token, { appHint: reporting.clientID })).status).toBe(403);
		expect(await choosePermissionWith(session, coding.clientID, 'delete')).toBe(200);
		expect((await invoke('person_connected_app_delete', coding.token, { appHint: reporting.clientID })).status).toBe(200);
		expect((await invoke('person_list', reporting.token)).status).toBe(401);
		expect((await invoke('person_list', coding.token)).status).toBe(200);

		const { data: kept } = await record.from('credential').select('name').eq('member_id', memberID).eq('kind', 'oauth_client');
		expect(kept?.map((credential) => credential.name)).not.toContain(reporting.clientID);
	}, networkHookTimeout);
});

describe('an account that belongs to no company', () => {
	const strangerEmail = `${slug}-stranger@example.test`;
	let strangerAccountID = '';
	let strangerToken = '';

	beforeAll(async () => {
		const { data: account } = await record.auth.admin.createUser({
			email: strangerEmail,
			password: memberPassword,
			email_confirm: true
		});
		strangerAccountID = account.user?.id ?? '';
		const browser = createClient(projectURL, publishableKey, { auth: { persistSession: false } });
		const signedIn = await browser.auth.signInWithPassword({
			email: strangerEmail,
			password: memberPassword
		});
		strangerToken = signedIn.data.session?.access_token ?? '';
	}, networkHookTimeout);

	afterAll(async () => {
		if (strangerAccountID) await record.auth.admin.deleteUser(strangerAccountID);
	}, networkHookTimeout);

	test('is told that is what is missing, and where to start one', async () => {
		const answered = await reachingThePlane(toolServer, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				Authorization: `Bearer ${strangerToken}`
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
		});

		expect(answered.status).toBe(403);
		const refusal = (await answered.json()) as { message?: string };
		expect(refusal.message).toContain('belongs to no company yet');
		expect(refusal.message).toContain('https://intern.kim/start');
	}, networkHookTimeout);
});
