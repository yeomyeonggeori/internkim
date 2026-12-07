import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `model-rules-${Date.now()}`;
const now = new Date('2026-12-07T00:00:00.000Z');

let companyID = '';
let adminID = '';
let colleagueID = '';
let admin: ReturnType<typeof asMember>;
let colleague: ReturnType<typeof asMember>;

type ToolAnswer = { status: number; body: unknown };

async function signedInMember(memberID: string, email: string): Promise<ReturnType<typeof asMember>> {
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user?.id, status: 'active' }).eq('id', memberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return asMember({ projectURL, publishableKey }, session.accessToken);
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Model Rule Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	adminID = provisioned.adminMemberID;
	colleagueID = await addMember(client, companyID, `${slug}-colleague@example.test`);
	admin = await signedInMember(adminID, `${slug}-admin@example.test`);
	colleague = await signedInMember(colleagueID, `${slug}-colleague@example.test`);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function asAdmin(name: string, input: Record<string, unknown> = {}): Promise<ToolAnswer> {
	return heldToTheContract(name, await runToolOverTheRecord(admin, client, adminID, name, input, now, leavesTaskLabelsUndecided, []));
}

async function asColleague(name: string, input: Record<string, unknown> = {}): Promise<ToolAnswer> {
	return heldToTheContract(name, await runToolOverTheRecord(colleague, client, colleagueID, name, input, now, leavesTaskLabelsUndecided, []));
}

function resultOf(answer: ToolAnswer): Record<string, unknown> {
	return (answer.body as { result: Record<string, unknown> }).result;
}

function rulesOf(answer: ToolAnswer): Record<string, unknown>[] {
	return resultOf(answer).rules as Record<string, unknown>[];
}

describe('model rules', () => {
	test('are an administrator\'s to read and to write', async () => {
		const refusedRead = await asColleague('company_model_rule_list');
		const refusedWrite = await asColleague('company_model_rule_add', { name: '몰래', matcher: 'regex', pattern: 'x' });

		expect(refusedRead.status).toBe(403);
		expect(refusedWrite.status).toBe(403);
		const { count } = await client.from('company_model_rule').select('id', { count: 'exact', head: true }).eq('company_id', companyID);
		expect(count).toBe(0);
	});

	test('are added, listed by name, changed and deleted', async () => {
		const masked = await asAdmin('company_model_rule_add', { name: '프로젝트 번호', matcher: 'regex', pattern: 'PRJ-[0-9]{4}' });
		expect(masked.status).toBe(200);
		expect(resultOf(masked)).toMatchObject({ matcher: 'regex', pattern: 'PRJ-[0-9]{4}', description: null, action: 'mask' });

		const judged = await asAdmin('company_model_rule_add', { name: '계약 금액', matcher: 'jev', description: '미공개 계약 금액', action: 'log' });
		expect(judged.status).toBe(200);

		const listed = await asAdmin('company_model_rule_list');
		expect(rulesOf(listed).map((rule) => rule.name)).toEqual(['계약 금액', '프로젝트 번호']);

		const blocking = await asAdmin('company_model_rule_update', { ruleHint: '계약 금액', action: 'block' });
		expect(resultOf(blocking)).toMatchObject({ ruleID: resultOf(judged).ruleID, action: 'block', description: '미공개 계약 금액' });

		const renamed = await asAdmin('company_model_rule_update', { ruleHint: resultOf(masked).ruleID, name: '프로젝트 코드', pattern: 'PRJ-[0-9]{5}' });
		expect(resultOf(renamed)).toMatchObject({ name: '프로젝트 코드', pattern: 'PRJ-[0-9]{5}', action: 'mask' });

		const deleted = await asAdmin('company_model_rule_delete', { ruleHint: resultOf(masked).ruleID });
		expect(resultOf(deleted).ruleID).toBe(resultOf(masked).ruleID);

		const again = await asAdmin('company_model_rule_delete', { ruleHint: resultOf(masked).ruleID });
		expect((again.body as { errorCode?: string }).errorCode).toBe('company_model_rule_not_found');
		expect(rulesOf(await asAdmin('company_model_rule_list')).map((rule) => rule.name)).toEqual(['계약 금액']);
	});

	test('refuse a pattern the host cannot match, and a rule shaped for the other kind', async () => {
		const lookahead = await asAdmin('company_model_rule_add', { name: 'lookahead', matcher: 'regex', pattern: 'foo(?!bar)' });
		const unclosed = await asAdmin('company_model_rule_add', { name: 'unclosed', matcher: 'regex', pattern: '[unclosed' });
		const blockingRegex = await asAdmin('company_model_rule_add', { name: 'blocking regex', matcher: 'regex', pattern: 'x', action: 'block' });
		const jevWithoutAction = await asAdmin('company_model_rule_add', { name: 'no action', matcher: 'jev', description: '미공개 계약 금액' });
		const jevWithPattern = await asAdmin('company_model_rule_update', { ruleHint: '계약 금액', pattern: 'x' });

		for (const refused of [lookahead, unclosed, blockingRegex, jevWithoutAction, jevWithPattern]) {
			expect(refused.status).toBe(400);
		}
		expect(rulesOf(await asAdmin('company_model_rule_list')).map((rule) => rule.name)).toEqual(['계약 금액']);
	});
});
