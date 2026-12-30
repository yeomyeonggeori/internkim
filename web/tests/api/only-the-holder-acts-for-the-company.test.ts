import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { z } from 'zod';
import { addMember, asMember, controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { theHolderNamedBy } from '../../../supabase/functions/_shared/host-holder';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

mock.module('$env/dynamic/private', () => ({ env: environment }));

const networkHookTimeout = 60_000;
const credentials = { projectURL, publishableKey, serviceRoleKey, signingKey };
const client = controlPlane(credentials);
const slug = `only-the-holder-${Date.now()}`;
const speakerEmail = `${slug}-speaker@example.test`;
const refusalsOfTheCaller = [401, 403, 409];
const routesThatTakeAScheduledJobSecret = ['unclosed-shifts', 'record-changed'];
const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const agentRoutesDirectory = new URL('../../src/routes/api/agent/', import.meta.url);

type HostRoute = (event: never) => unknown;

type AgentRoute = { path: string; method: string; handle: HostRoute };

function isHostRoute(exported: unknown): exported is HostRoute {
	return typeof exported === 'function';
}

async function handlersOf(path: string): Promise<AgentRoute[]> {
	const module: unknown = await import(new URL(`${path}/+server.ts`, agentRoutesDirectory).href);
	return methods.flatMap((method) => {
		const handle: unknown = Reflect.get(Object(module), method);
		return isHostRoute(handle) ? [{ path, method, handle }] : [];
	});
}

const agentRoutes = (
	await Promise.all(
		readdirSync(agentRoutesDirectory, { recursive: true, encoding: 'utf8' })
			.filter((file) => basename(file) === '+server.ts')
			.map((file) => dirname(file))
			.filter((path) => !routesThatTakeAScheduledJobSecret.includes(path))
			.map(handlersOf)
	)
).flat();

const thrownStatusSchema = z.object({ status: z.number() });

let companyID = '';
let holderSession = '';
let followerSession = '';

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Only The Holder', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	holderSession = (await claimABoxWithItsSession(credentials, companyID)).session.accessToken;
	followerSession = (await claimABoxWithItsSession(credentials, companyID)).session.accessToken;
	const speakerID = await addMember(client, companyID, speakerEmail);
	const account = await client.auth.admin.createUser({ email: speakerEmail, email_confirm: true });
	if (account.error) throw new Error(`an account for ${speakerEmail}: ${account.error.message}`);
	await client.from('member').update({ user_id: account.data.user.id, status: 'active' }).eq('id', speakerID);
}, networkHookTimeout);

afterAll(async () => {
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const { user_id } of members ?? []) {
		if (user_id) await client.auth.admin.deleteUser(user_id);
	}
}, networkHookTimeout);

function eventFor(route: AgentRoute, bearer: string): never {
	const request = new Request(`https://intern.example.test/api/agent/${route.path}`, {
		method: route.method,
		headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
		body: route.method === 'GET' ? undefined : JSON.stringify({ kind: 'email', externalID: speakerEmail })
	});
	const event = { request, url: new URL(request.url), platform: { env: environment } };
	return event as never;
}

async function statusAnswering(route: AgentRoute, bearer: string): Promise<number> {
	try {
		const answered = await route.handle(eventFor(route, bearer));
		return z.instanceof(Response).parse(answered).status;
	} catch (refusal) {
		return thrownStatusSchema.parse(refusal).status;
	}
}

for (const route of agentRoutes) {
	test(`${route.method} /api/agent/${route.path} refuses a follower and lets the holder through`, async () => {
		expect(await statusAnswering(route, followerSession)).toBe(409);
		expect(refusalsOfTheCaller).not.toContain(await statusAnswering(route, holderSession));
	});
}

function statusRefusing(run: () => unknown): number | null {
	try {
		run();
		return null;
	} catch (refusal) {
		if (refusal instanceof Response) return refusal.status;
		throw refusal;
	}
}

test('an edge function a host calls refuses a follower and acts for the holder', async () => {
	const followerAnswer = await asMember(credentials, followerSession).rpc('my_box_holds_the_company');
	const holderAnswer = await asMember(credentials, holderSession).rpc('my_box_holds_the_company');

	expect(statusRefusing(() => theHolderNamedBy(followerAnswer, followerSession))).toBe(409);
	expect(theHolderNamedBy(holderAnswer, holderSession).companyID).toBe(companyID);
});
