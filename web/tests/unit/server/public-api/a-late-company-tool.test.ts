import { afterAll, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { controlPlane } from '$lib/server/control-plane';
import type { CallingMember } from '$lib/server/member-request';
import { timeoutSecondOfTool } from '$lib/server/public-api/catalog';
import { hostRefusalOfAToolItLacks, toolCalledByMember } from '$lib/server/public-api/tool-call';

const unreached = controlPlane({ projectURL: 'https://project.example.test', serviceRoleKey: 'service-role' });

const member: CallingMember = {
	accessToken: '',
	caller: unreached,
	record: unreached,
	memberID: '22222222-2222-2222-2222-222222222222',
	companyID: '33333333-3333-3333-3333-333333333333',
	email: 'sample@example.com',
	permission: 'write',
	tokenName: '',
	isConnectedClient: true,
	connectionID: null,
	isAgentSession: false,
	recordChanged: new Set()
};

const mail = { input: { to: ['sample@example.com'], subject: '견본', text: '견본' } };

const waited: number[] = [];
let gatewayAnswer: { status: number; body: unknown };

const gateway = Bun.serve({
	port: 0,
	fetch: async (request) => {
		waited.push(z.object({ timeoutSecond: z.number() }).parse(await request.json()).timeoutSecond);
		return Response.json(gatewayAnswer);
	}
});

afterAll(() => gateway.stop(true));

function mailSent() {
	const environment = { GATEWAY_URL: gateway.url.origin, GATEWAY_ADMIN_TOKEN: 'the-token' };
	return toolCalledByMember({ environment, appAddress: 'https://space.example.test' }, member, 'mail_message_send', mail);
}

describe('a tool the company runs', () => {
	test('is waited for longer than it may take', async () => {
		gatewayAnswer = { status: 200, body: { outcome: 'succeeded' } };
		expect((await mailSent()).status).toBe(200);
		expect(waited[0]).toBeGreaterThan(timeoutSecondOfTool('mail_message_send'));
	});

	test('that did not answer in time says the work may be done, and is not called safe to repeat', async () => {
		gatewayAnswer = { status: 504, body: { error: 'call_timed_out' } };
		const answer = await mailSent();
		expect(answer.status).toBe(504);
		expect(answer.body).toMatchObject({ errorCode: 'answer_late', retryable: false, safeRetry: false });
	});

	test('that the computer is too old to have says so, instead of blaming the token', async () => {
		gatewayAnswer = { status: 403, body: { error: hostRefusalOfAToolItLacks } };
		const answer = await mailSent();
		expect(answer.status).toBe(409);
		expect(answer.body).toMatchObject({ errorCode: 'host_behind', retryable: false });
	});

	test('that the computer denies for another reason keeps that reason', async () => {
		gatewayAnswer = { status: 403, body: { error: 'asserted requester is not active member' } };
		expect(await mailSent()).toEqual({ status: 403, body: { error: 'asserted requester is not active member' } });
	});
});
