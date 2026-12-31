import { afterEach, describe, expect, test } from 'bun:test';
import { isAgentSession } from '../../../src/lib/server/control-plane';
import { callingMember } from '../../../src/lib/server/member-request';
import { toolCalledByMember } from '../../../src/lib/server/public-api/tool-call';
import { recordTokenFor } from '../../../src/lib/server/record-token';

const projectURL = 'https://example.supabase.co';
const signingKey = JSON.stringify({ kty: 'oct', k: Buffer.from('a-local-secret-of-at-least-thirty-two-characters').toString('base64url') });
const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: 'publishable-key',
	SUPABASE_SECRET_KEY: 'secret-key',
	SUPABASE_JWT_SIGNING_KEY: signingKey
};
const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
});

function answerTheMemberLookup(): void {
	globalThis.fetch = Object.assign(
		async () => Response.json({ id: '22222222-2222-2222-2222-222222222222', company_id: '33333333-3333-3333-3333-333333333333', email: 'member@example.com' }),
		{ preconnect() {} }
	);
}

async function approvalFrom(appMetadata: Record<string, string> | undefined) {
	const { accessToken } = await recordTokenFor(signingKey, projectURL, {
		userID: '11111111-1111-1111-1111-111111111111',
		email: 'member@example.com',
		appMetadata
	});
	answerTheMemberLookup();
	const request = new Request('https://space.example.test/api/v1/tools', { headers: { Authorization: `Bearer ${accessToken}` } });
	const member = await callingMember(request, environment);
	return toolCalledByMember({ environment, appAddress: 'https://space.example.test' }, member, 'host_run_approve', {
		input: { taskRunID: 'run-1', holdID: 'hold-1', decision: 'approve' }
	});
}

describe('a call the agent holds', () => {
	test('is not approved by the session the agent acts through', async () => {
		const answered = await approvalFrom({ held_by: 'agent' });
		expect(answered.status).toBe(403);
		expect(answered.body).toMatchObject({ error: expect.stringContaining('the person who asked for the run') });
	});

	test('is carried to the company host when the person answers it themself', async () => {
		expect((await approvalFrom(undefined)).status).toBe(503);
	});
});

test('a token that is no session at all is not the agent', () => {
	expect(isAgentSession('ik_0f1e2d3c')).toBe(false);
	expect(isAgentSession('eyJhbGciOi.body.sig')).toBe(false);
});
