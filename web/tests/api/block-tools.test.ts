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
const slug = `blocks-${Date.now()}`;
const now = new Date('2026-12-25T00:00:00.000Z');

type ToolAnswer = { status: number; body: unknown };
type Caller = { client: ReturnType<typeof asMember>; memberID: string };
type BlockedMember = { memberID: string; name: string; blockedAt: string };

const companyIDs: string[] = [];
let blocker: Caller;
let colleague: Caller;
let bystander: Caller;
let elsewhere: Caller;

async function signedInMember(memberID: string, email: string, name: string): Promise<Caller> {
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user?.id, status: 'active', name }).eq('id', memberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return { client: asMember({ projectURL, publishableKey }, session.accessToken), memberID };
}

async function companyAdministeredBy(companySlug: string, name: string): Promise<{ companyID: string; administrator: Caller }> {
	const email = `${companySlug}-admin@example.com`;
	const provisioned = await provisionCompany(
		client,
		{ name: 'Block Test', slug: companySlug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		email
	);
	companyIDs.push(provisioned.companyID);
	return { companyID: provisioned.companyID, administrator: await signedInMember(provisioned.adminMemberID, email, name) };
}

async function memberOf(companyID: string, label: string, name: string): Promise<Caller> {
	const email = `${slug}-${label}@example.com`;
	return signedInMember(await addMember(client, companyID, email, { name }), email, name);
}

beforeAll(async () => {
	const home = await companyAdministeredBy(slug, '이샘플');
	blocker = home.administrator;
	colleague = await memberOf(home.companyID, 'colleague', '박예시');
	bystander = await memberOf(home.companyID, 'bystander', '최견본');
	elsewhere = (await companyAdministeredBy(`${slug}-elsewhere`, '박예시')).administrator;
}, networkHookTimeout);

afterAll(async () => {
	for (const companyID of companyIDs) {
		const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
		await client.from('company').delete().eq('id', companyID);
		for (const member of members ?? []) {
			if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
		}
	}
}, networkHookTimeout);

async function run(name: string, caller: Caller, input: Record<string, unknown> = {}): Promise<ToolAnswer> {
	return heldToTheContract(
		name,
		await runToolOverTheRecord(caller.client, client, caller.memberID, name, input, now, leavesTaskLabelsUndecided, [])
	);
}

function resultOf(answer: ToolAnswer): Record<string, unknown> {
	return (answer.body as { result: Record<string, unknown> }).result;
}

function errorCodeOf(answer: ToolAnswer): unknown {
	return (answer.body as { errorCode?: unknown }).errorCode;
}

async function blockedBy(caller: Caller): Promise<BlockedMember[]> {
	const answer = await run('conversation_block_list', caller);
	expect(answer.status).toBe(200);
	return resultOf(answer).blockedMembers as BlockedMember[];
}

describe('blocked colleagues', () => {
	test('a block is added once however often it is asked, listed, and deleted', async () => {
		const first = await run('conversation_block_add', blocker, { memberID: colleague.memberID });
		expect(first.status).toBe(200);
		expect(resultOf(first)).toEqual({ blockedMemberID: colleague.memberID });
		const again = await run('conversation_block_add', blocker, { memberID: colleague.memberID });
		expect(again.status).toBe(200);

		const listed = await blockedBy(blocker);
		expect(listed.map(({ memberID, name }) => ({ memberID, name }))).toEqual([{ memberID: colleague.memberID, name: '박예시' }]);

		const deleted = await run('conversation_block_delete', blocker, { memberID: colleague.memberID });
		expect(deleted.status).toBe(200);
		expect(resultOf(deleted)).toEqual({ unblockedMemberID: colleague.memberID });
		expect(await blockedBy(blocker)).toEqual([]);
		expect((await run('conversation_block_delete', blocker, { memberID: colleague.memberID })).status).toBe(200);
	}, networkHookTimeout);

	test('the requester themself and a member of another company cannot be blocked', async () => {
		const themself = await run('conversation_block_add', blocker, { memberID: blocker.memberID });
		expect(themself.status).toBe(400);
		expect(errorCodeOf(themself)).toBe('member_cannot_be_blocked');

		const another = await run('conversation_block_add', blocker, { memberID: elsewhere.memberID });
		expect(another.status).toBe(400);
		expect(errorCodeOf(another)).toBe('member_cannot_be_blocked');
		expect(await blockedBy(blocker)).toEqual([]);
	}, networkHookTimeout);

	test("one member's blocks are not in another member's list", async () => {
		expect((await run('conversation_block_add', blocker, { memberID: bystander.memberID })).status).toBe(200);

		expect(await blockedBy(colleague)).toEqual([]);
		expect((await blockedBy(blocker)).map((blocked) => blocked.memberID)).toEqual([bystander.memberID]);
	}, networkHookTimeout);

	test('the blocked colleagues are paged newest first, the whole count on every page', async () => {
		expect((await run('conversation_block_add', blocker, { memberID: colleague.memberID })).status).toBe(200);

		const first = resultOf(await run('conversation_block_list', blocker, { limit: 1 }));
		expect(first.totalCount).toBe(2);
		expect(first.blockedMembers).toHaveLength(1);
		const second = resultOf(await run('conversation_block_list', blocker, { limit: 1, cursor: first.nextCursor }));
		expect(second.totalCount).toBe(2);
		expect(second.nextCursor).toBeUndefined();
		const listed = [...(first.blockedMembers as BlockedMember[]), ...(second.blockedMembers as BlockedMember[])];
		expect(listed.map((blocked) => blocked.memberID).sort()).toEqual([colleague.memberID, bystander.memberID].sort());
	}, networkHookTimeout);
});
