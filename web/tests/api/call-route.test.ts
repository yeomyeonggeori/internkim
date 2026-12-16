import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { z } from 'zod';
import { addMember, controlPlane, issuePersonalAccessToken, provisionCompany } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { createMockFetch } from '../unit/test-fetch';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

type SFURequest = { method: string; path: string; body: unknown };

const sfuOrigin = 'https://rtc.live.cloudflare.com';
const sfuRequests: SFURequest[] = [];
let openedSessions = 0;
const throughTheNetwork = globalThis.fetch;

function sfuAnswer(path: string): Response {
	if (path.endsWith('/sessions/new')) {
		openedSessions += 1;
		return Response.json({ sessionId: `sfu-session-${openedSessions}` }, { status: 201 });
	}
	return Response.json({ requiresImmediateRenegotiation: false, tracks: [] });
}

globalThis.fetch = createMockFetch(async (input, init) => {
	const address = new URL(input instanceof Request ? input.url : String(input));
	if (address.origin !== sfuOrigin) return throughTheNetwork(input, init);
	const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
	sfuRequests.push({ method: init?.method ?? 'GET', path: address.pathname, body });
	return sfuAnswer(address.pathname);
});

const { POST: startCall } = await import('../../src/routes/api/v1/calls/+server');
const { GET: readCall } = await import('../../src/routes/api/v1/calls/[callID]/+server');
const { POST: joinCall } = await import('../../src/routes/api/v1/calls/[callID]/sessions/+server');
const { PATCH: keepSession, DELETE: leaveCall } = await import('../../src/routes/api/v1/calls/[callID]/sessions/[sessionID]/+server');
const { POST: addTracks } = await import('../../src/routes/api/v1/calls/[callID]/sessions/[sessionID]/tracks/+server');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `call-api-${Date.now()}`;
const platform = { env: { REALTIME_SFU_APP_ID: 'sample-app', REALTIME_SFU_APP_TOKEN: 'sample-token' } };
const offer = { type: 'offer', sdp: 'v=0' };

type Answered = { status: number; body: unknown };
type Route = (event: never) => Response | Promise<Response>;
type Tokens = { host: string; guest: string; reader: string; outsider: string; unpaid: string };

const companyIDs: string[] = [];
const tokens: Tokens = { host: '', guest: '', reader: '', outsider: '', unpaid: '' };

async function companyWithMember(name: string, subscriptionStatus: string | null): Promise<{ companyID: string; memberID: string }> {
	const provisioned = await provisionCompany(
		client,
		{ name, slug: `${slug}-${companyIDs.length}`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-${companyIDs.length}-admin@example.test`
	);
	companyIDs.push(provisioned.companyID);
	await client.from('company').update({ subscription_status: subscriptionStatus }).eq('id', provisioned.companyID);
	return { companyID: provisioned.companyID, memberID: await activeMember(provisioned.companyID, `${slug}-${companyIDs.length}-first@example.test`, '이샘플') };
}

async function activeMember(companyID: string, email: string, name: string): Promise<string> {
	const memberID = await addMember(client, companyID, email);
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user?.id, status: 'active', name }).eq('id', memberID);
	return memberID;
}

beforeAll(async () => {
	const paying = await companyWithMember('Call Paying', 'active');
	const guestID = await activeMember(paying.companyID, `${slug}-guest@example.test`, '박예시');
	const other = await companyWithMember('Call Other', 'active');
	const unpaid = await companyWithMember('Call Unpaid', null);
	tokens.host = await issuePersonalAccessToken(client, paying.memberID, 'host', 'delete');
	tokens.guest = await issuePersonalAccessToken(client, guestID, 'guest', 'delete');
	tokens.reader = await issuePersonalAccessToken(client, paying.memberID, 'reader', 'read');
	tokens.outsider = await issuePersonalAccessToken(client, other.memberID, 'outsider', 'delete');
	tokens.unpaid = await issuePersonalAccessToken(client, unpaid.memberID, 'unpaid', 'delete');
}, networkHookTimeout);

afterAll(async () => {
	globalThis.fetch = throughTheNetwork;
	for (const companyID of companyIDs) {
		const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
		await client.from('company').delete().eq('id', companyID);
		for (const member of members ?? []) {
			if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
		}
	}
}, networkHookTimeout);

beforeEach(() => {
	sfuRequests.length = 0;
});

async function answered(route: Route, path: string, token: string, method: string, params: Record<string, string>, body?: unknown): Promise<Answered> {
	const request = new Request(`https://api.example.test/api/v1${path}`, {
		method,
		headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	try {
		const response = await route({ request, url: new URL(request.url), params, platform } as never);
		const text = await response.text();
		return { status: response.status, body: text ? JSON.parse(text) : null };
	} catch (thrown) {
		const refusal = z.object({ status: z.number(), body: z.unknown() }).safeParse(thrown);
		if (!refusal.success) throw thrown;
		return refusal.data;
	}
}

async function started(token = tokens.host): Promise<string> {
	const answer = await answered(startCall, '/calls', token, 'POST', {});
	expect(answer.status).toBe(201);
	return z.object({ callID: z.string() }).parse(answer.body).callID;
}

async function joined(callID: string, token: string): Promise<string> {
	const answer = await answered(joinCall, `/calls/${callID}/sessions`, token, 'POST', { callID });
	expect(answer.status).toBe(201);
	return z.object({ sessionID: z.string() }).parse(answer.body).sessionID;
}

function roster(callID: string, token = tokens.host): Promise<Answered> {
	return answered(readCall, `/calls/${callID}`, token, 'GET', { callID });
}

function tracks(callID: string, sessionID: string, token: string, body: unknown): Promise<Answered> {
	return answered(addTracks, `/calls/${callID}/sessions/${sessionID}/tracks`, token, 'POST', { callID, sessionID }, body);
}

describe('a group call', () => {
	test('comes with a subscription that pays', async () => {
		expect((await answered(startCall, '/calls', tokens.unpaid, 'POST', {})).status).toBe(402);
	});

	test('is started only by a token that may write', async () => {
		expect((await answered(startCall, '/calls', tokens.reader, 'POST', {})).status).toBe(403);
	});

	test('is reached by its id from the same company only', async () => {
		const callID = await started();
		expect(await roster(callID, tokens.guest)).toEqual({ status: 200, body: { callID, participants: [] } });
		expect((await roster(callID, tokens.outsider)).status).toBe(404);
		expect((await answered(joinCall, `/calls/${callID}/sessions`, tokens.outsider, 'POST', { callID })).status).toBe(404);
		expect(sfuRequests).toEqual([]);
	});

	test('lists who joined, with the tracks each publishes', async () => {
		const callID = await started();
		const hostSession = await joined(callID, tokens.host);
		const guestSession = await joined(callID, tokens.guest);
		const published = await tracks(callID, guestSession, tokens.guest, {
			sessionDescription: offer,
			tracks: [{ location: 'local', mid: '0', trackName: 'audio' }, { location: 'local', mid: '1', trackName: 'video' }]
		});
		expect(published.status).toBe(200);
		expect(sfuRequests.at(-1)).toEqual({
			method: 'POST',
			path: `/v1/apps/sample-app/sessions/${guestSession}/tracks/new`,
			body: { sessionDescription: offer, tracks: [{ location: 'local', mid: '0', trackName: 'audio' }, { location: 'local', mid: '1', trackName: 'video' }] }
		});
		const participants = z.object({ participants: z.array(z.object({ sessionID: z.string(), name: z.string(), tracks: z.array(z.string()) })) })
			.parse((await roster(callID)).body).participants;
		expect(participants.toSorted((first, second) => first.name.localeCompare(second.name))).toEqual([
			{ sessionID: guestSession, name: '박예시', tracks: ['audio', 'video'] },
			{ sessionID: hostSession, name: '이샘플', tracks: [] }
		].map((participant) => expect.objectContaining(participant)));
	});

	test('hands a participant only the tracks of another session present in it', async () => {
		const callID = await started();
		const hostSession = await joined(callID, tokens.host);
		const guestSession = await joined(callID, tokens.guest);
		const elsewhere = await joined(await started(), tokens.guest);
		const receiving = (sessionId: string) => ({ tracks: [{ location: 'remote', sessionId, trackName: 'video' }] });
		expect((await tracks(callID, hostSession, tokens.host, receiving(guestSession))).status).toBe(200);
		expect((await tracks(callID, hostSession, tokens.host, receiving(elsewhere))).status).toBe(403);
		expect((await tracks(callID, hostSession, tokens.host, receiving(hostSession))).status).toBe(403);
		expect((await tracks(callID, guestSession, tokens.host, receiving(hostSession))).status).toBe(404);
	});

	test('forgets a participant who left', async () => {
		const callID = await started();
		const hostSession = await joined(callID, tokens.host);
		const guestSession = await joined(callID, tokens.guest);
		const left = await answered(leaveCall, `/calls/${callID}/sessions/${guestSession}`, tokens.guest, 'DELETE', { callID, sessionID: guestSession });
		expect(left.status).toBe(204);
		const participants = z.object({ participants: z.array(z.object({ sessionID: z.string() })) }).parse((await roster(callID)).body).participants;
		expect(participants.map((participant) => participant.sessionID)).toEqual([hostSession]);
		const receiving = { tracks: [{ location: 'remote', sessionId: guestSession, trackName: 'audio' }] };
		expect((await tracks(callID, hostSession, tokens.host, receiving)).status).toBe(403);
	});

	test('shows whether a participant turned their camera off', async () => {
		const callID = await started();
		const hostSession = await joined(callID, tokens.host);
		const kept = await answered(keepSession, `/calls/${callID}/sessions/${hostSession}`, tokens.host, 'PATCH', { callID, sessionID: hostSession }, { isCameraOn: false });
		expect(kept.status).toBe(204);
		expect((await roster(callID)).body).toEqual({
			callID,
			participants: [expect.objectContaining({ sessionID: hostSession, isCameraOn: false, isMicrophoneOn: true })]
		});
	});

	test('refuses a body the SFU would not take before asking it', async () => {
		const callID = await started();
		const hostSession = await joined(callID, tokens.host);
		sfuRequests.length = 0;
		const screen = { sessionDescription: offer, tracks: [{ location: 'local', mid: '0', trackName: 'screen' }] };
		expect((await tracks(callID, hostSession, tokens.host, screen)).status).toBe(400);
		expect(sfuRequests).toEqual([]);
	});
});
