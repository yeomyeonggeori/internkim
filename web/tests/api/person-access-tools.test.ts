import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, issuePersonalAccessToken, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import type { PersonTokenListResult as TokenPage } from '../../src/lib/server/public-api/catalog/person-access';
import type { ToolBearer } from '../../src/lib/server/public-api/record/company';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `person-access-${Date.now()}`;
const now = new Date();
const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

type Caller = { memberID: string; accessToken: string; client: ReturnType<typeof asMember> };

let companyID = '';
let sample: Caller;
let admin: Caller;

async function signedInMember(memberID: string, email: string): Promise<Caller> {
	const { data: account, error } = await client.auth.admin.createUser({ email, email_confirm: true });
	if (error) throw new Error(`the test could not create ${email}: ${error.message}`);
	await client.from('member').update({ user_id: account.user.id, status: 'active' }).eq('id', memberID);
	const { accessToken } = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return { memberID, accessToken, client: asMember({ projectURL, publishableKey }, accessToken) };
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Person Access Sample', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	const sampleID = await addMember(client, companyID, `${slug}-sample@example.test`);
	sample = await signedInMember(sampleID, `${slug}-sample@example.test`);
	admin = await signedInMember(provisioned.adminMemberID, `${slug}-admin@example.test`);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function calledBy(caller: Caller, name: string, input: Record<string, unknown>, bearerOf: Partial<ToolBearer> = {}) {
	const place = { environment: environment, appAddress: 'https://intern.example.test' };
	const bearer: ToolBearer = { accessToken: caller.accessToken, permission: 'delete', tokenName: '', isAgentSession: false, ...bearerOf };
	return heldToTheContract(
		name,
		await runToolOverTheRecord(
			caller.client, client, caller.memberID, name, input, now, leavesTaskLabelsUndecided,
			[], place, undefined, undefined, undefined, bearer
		)
	);
}

function resultOf<Result>(answer: { status: number; body: unknown }): Result {
	expect(answer.status).toBe(200);
	return (answer.body as { result: Result }).result;
}

function refusalOf(answer: { status: number; body: unknown }): { status: number; error: string; errorCode?: string } {
	return { status: answer.status, ...(answer.body as { error: string; errorCode?: string }) };
}

function asSample(name: string, input: Record<string, unknown> = {}, bearerOf?: Partial<ToolBearer>) {
	return calledBy(sample, name, input, bearerOf);
}

describe("the requester's own personal access tokens", () => {
	let laptopToken = '';

	beforeAll(async () => {
		laptopToken = await issuePersonalAccessToken(client, sample.memberID, 'laptop', 'delete');
		await issuePersonalAccessToken(client, sample.memberID, 'widget', 'read');
		await issuePersonalAccessToken(client, admin.memberID, 'administrator', 'delete');
	});

	test('are listed a page at a time, never with a value, and say which makes the call', async () => {
		const first = resultOf<TokenPage>(await asSample('person_token_list', { limit: 1 }, { tokenName: 'laptop' }));
		expect(first.tokens).toEqual([
			{
				tokenName: 'laptop',
				permission: 'delete',
				expiresAt: expect.any(String),
				lastUsedAt: null,
				madeThroughClientID: null,
				isMakingThisCall: true
			}
		]);
		expect(first.totalCount).toBe(2);

		const second = resultOf<TokenPage>(await asSample('person_token_list', { limit: 1, cursor: first.nextCursor }, { tokenName: 'laptop' }));
		expect(second.tokens.map((token) => token.tokenName)).toEqual(['widget']);
		expect(second.tokens[0].isMakingThisCall).toBe(false);
		expect(second.nextCursor).toBeUndefined();
		expect(JSON.stringify([first, second])).not.toContain(laptopToken);
	});

	test('are revoked by the rule the token route follows', async () => {
		expect(refusalOf(await asSample('person_token_delete', { tokenName: 'laptop' }, { tokenName: 'laptop' })).status).toBe(400);
		expect(refusalOf(await asSample('person_token_delete', { tokenName: 'laptop' }, { tokenName: 'widget', permission: 'read' })).status).toBe(403);

		expect(resultOf<object>(await asSample('person_token_delete', { tokenName: 'widget' }, { tokenName: 'laptop' }))).toEqual({ tokenName: 'widget' });
		const left = resultOf<TokenPage>(await asSample('person_token_list'));
		expect(left.tokens.map((token) => token.tokenName)).toEqual(['laptop']);
	});

	test("reach nobody else's", async () => {
		expect(refusalOf(await asSample('person_token_delete', { tokenName: 'administrator' }))).toMatchObject({
			status: 404,
			errorCode: 'person_token_not_found'
		});
		const theirs = resultOf<TokenPage>(await calledBy(admin, 'person_token_list', {}));
		expect(theirs.tokens.map((token) => token.tokenName)).toEqual(['administrator']);
	});
});

describe('the apps the requester connected', () => {
	test('are none until one is allowed, and none is disconnected by a guess', async () => {
		expect(resultOf<object>(await asSample('person_connected_app_list'))).toEqual({ apps: [], totalCount: 0 });
		expect(refusalOf(await asSample('person_connected_app_delete', { appHint: 'Sample app' }))).toMatchObject({
			status: 409,
			errorCode: 'connected_app_not_found'
		});
	});
});
