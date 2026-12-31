import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import type { HostComputer as Computer } from '../../src/lib/server/public-api/catalog/host-computer';
import type { ToolBearer } from '../../src/lib/server/public-api/record/company';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';
import { claimABox, type ClaimedBox } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `host-computer-${Date.now()}`;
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
		{ name: 'Host Computer Tools Sample', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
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

let first: ClaimedBox;
let second: ClaimedBox;

beforeAll(async () => {
	first = await claimABox(client, companyID);
	second = await claimABox(client, companyID);
	await named(first, 'sample-office');
	await named(second, 'sample-annex');
}, networkHookTimeout);

async function named(box: ClaimedBox, hostName: string): Promise<void> {
	const { error } = await client.from('box').update({ host_name: hostName }).eq('public_key', box.publicKey);
	if (error) throw new Error(error.message);
}

async function calledBy(caller: Caller, name: string, input: Record<string, unknown>) {
	const place = { environment: environment, appAddress: 'https://intern.example.test' };
	const bearer: ToolBearer = { accessToken: caller.accessToken, permission: 'delete', tokenName: 'laptop', isAgentSession: false };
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

function asAdmin(name: string, input: Record<string, unknown> = {}) {
	return calledBy(admin, name, input);
}

function asSample(name: string, input: Record<string, unknown> = {}) {
	return calledBy(sample, name, input);
}

async function computersListed(): Promise<Computer[]> {
	return resultOf<{ computers: Computer[] }>(await asAdmin('host_computer_list')).computers;
}

describe('the computers a company runs on', () => {
	test('are shown to nobody but an administrator, who alone changes or disconnects one', async () => {
		for (const refused of [
			await asSample('host_computer_list'),
			await asSample('host_computer_update', { computerHint: first.publicKey, site: '별관' }),
			await asSample('host_computer_delete', { computerHint: first.publicKey, stopsTheAgent: true })
		]) {
			expect(refusalOf(refused)).toMatchObject({ status: 403, errorCode: 'administrator_only' });
		}
		expect(await computersListed()).toHaveLength(2);
	});

	test('are answered with their state and none of the keys that seal to them', async () => {
		const listed = resultOf<Record<string, unknown>>(await asAdmin('host_computer_list'));
		expect(listed).toMatchObject({ newestBackupAt: null, connectionFile: { isIssued: false, lastSeenAt: null } });
		expect((await computersListed()).map((computer) => computer.name).sort()).toEqual(['sample-annex', 'sample-office']);
		for (const box of [first, second]) expect(JSON.stringify(listed)).not.toContain(box.encryptionKey);
	});

	test('are placed by their name, and asked about when a name reaches both', async () => {
		const placed = resultOf<Computer>(await asAdmin('host_computer_update', { computerHint: 'sample-office', site: '본사 2층' }));
		expect(placed).toMatchObject({ computerID: first.publicKey, site: '본사 2층' });
		expect((await computersListed()).find((computer) => computer.computerID === first.publicKey)?.site).toBe('본사 2층');

		const ambiguous = refusalOf(await asAdmin('host_computer_update', { computerHint: 'sample', site: '별관' }));
		expect(ambiguous).toMatchObject({ status: 409, errorCode: 'interaction_required' });
	});

	test('are not reached from another company', async () => {
		const other = await provisionCompany(
			client,
			{ name: 'Another Sample', slug: `${slug}-other`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
			`${slug}-other-admin@example.test`
		);
		try {
			const theirs = await claimABox(client, other.companyID);
			const refused = refusalOf(await asAdmin('host_computer_delete', { computerHint: theirs.publicKey, stopsTheAgent: true }));
			expect(refused).toMatchObject({ status: 409, errorCode: 'host_computer_not_found' });
			expect(await client.from('box').select('public_key').eq('public_key', theirs.publicKey)).toMatchObject({ data: [{ public_key: theirs.publicKey }] });
		} finally {
			await client.from('company').delete().eq('id', other.companyID);
		}
	}, networkHookTimeout);

	test('that nothing can take over from stay until the call says the agent may stop', async () => {
		const holdsTheKey = (await computersListed()).filter((computer) => computer.state !== 'waiting_for_company_key');
		expect(holdsTheKey.map((computer) => computer.computerID)).toEqual([first.publicKey]);

		expect(refusalOf(await asAdmin('host_computer_delete', { computerHint: first.publicKey }))).toMatchObject({
			status: 400,
			errorCode: 'host_computer_carries_the_company'
		});
		expect(resultOf<object>(await asAdmin('host_computer_delete', { computerHint: 'sample-annex' }))).toEqual({
			computerID: second.publicKey,
			name: 'sample-annex',
			remainingCount: 1
		});
		expect(resultOf<object>(await asAdmin('host_computer_delete', { computerHint: 'sample-office', stopsTheAgent: true }))).toMatchObject({
			remainingCount: 0
		});
		expect(await computersListed()).toEqual([]);
	});

	test('hosted in the cloud are removed in the app alone', async () => {
		const hosted = await claimABox(client, companyID);
		const { error } = await client.from('cloud_kim').insert({ company_id: companyID, box_key: hosted.publicKey, started_at: now.toISOString() });
		expect(error).toBeNull();

		const refused = refusalOf(await asAdmin('host_computer_delete', { computerHint: hosted.publicKey, stopsTheAgent: true }));
		expect(refused.status).toBe(422);
		expect(await computersListed()).toMatchObject([{ computerID: hosted.publicKey, isCloudKim: true }]);
	});
});
