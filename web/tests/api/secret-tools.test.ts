import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { base64URLOf, boxSealingSuite } from '../../src/lib/company/seal-to-box';
import { SecretBindingKind, SecretOwner, sealSecretField, type SecretSealing } from '../../src/lib/secret/secret';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `secrets-${Date.now()}`;
const now = new Date('2026-12-16T00:00:00.000Z');
const github = { kind: SecretBindingKind.Origin, target: 'https://github.com' };

let companyID = '';
let adminID = '';
let holderID = '';
let admin: ReturnType<typeof asMember>;
let holder: ReturnType<typeof asMember>;

type ToolAnswer = { status: number; body: unknown };

async function signedInMember(memberID: string, email: string): Promise<ReturnType<typeof asMember>> {
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user?.id, status: 'active' }).eq('id', memberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return asMember({ projectURL, publishableKey }, session.accessToken);
}

async function freshSealingKey(): Promise<string> {
	const pair = await boxSealingSuite.kem.generateKeyPair();
	return base64URLOf(new Uint8Array(await boxSealingSuite.kem.serializePublicKey(pair.publicKey)));
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Secret Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	adminID = provisioned.adminMemberID;
	holderID = await addMember(client, companyID, `${slug}-holder@example.test`);
	admin = await signedInMember(adminID, `${slug}-admin@example.test`);
	holder = await signedInMember(holderID, `${slug}-holder@example.test`);
	const { error } = await client.from('box_keyring').upsert({ company_id: companyID, sealing_key: await freshSealingKey() });
	if (error) throw new Error(error.message);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function asSample(name: string, input: Record<string, unknown> = {}): Promise<ToolAnswer> {
	return heldToTheContract(name, await runToolOverTheRecord(holder, client, holderID, name, input, now, leavesTaskLabelsUndecided, []));
}

async function asAdmin(name: string, input: Record<string, unknown> = {}): Promise<ToolAnswer> {
	return heldToTheContract(name, await runToolOverTheRecord(admin, client, adminID, name, input, now, leavesTaskLabelsUndecided, []));
}

function resultOf(answer: ToolAnswer): Record<string, unknown> {
	return (answer.body as { result: Record<string, unknown> }).result;
}

async function githubSignIn(sealing: SecretSealing, owner = SecretOwner.Requester): Promise<Record<string, unknown>> {
	const place = { owner, name: 'github', binding: github };
	return {
		owner,
		name: 'github',
		purpose: 'GitHub 로그인',
		bindingKind: github.kind,
		bindingTarget: 'github.com',
		plainFields: [{ label: '아이디', value: 'sample' }],
		secretFields: [{ label: '비밀번호', sealed: await sealSecretField('correct horse battery', sealing, place, '비밀번호') }]
	};
}

describe('a secret', () => {
	test('is sealed in the member\'s browser to the key the record names, kept, and listed without what it withholds', async () => {
		const sealing = resultOf(await asSample('secret_sealing_key_get')) as SecretSealing;
		expect(sealing).toMatchObject({ companyID, memberID: holderID });

		const kept = await asSample('secret_add', await githubSignIn(sealing));
		const listed = await asSample('secret_list');

		expect(kept.status).toBe(200);
		expect(resultOf(kept)).toMatchObject({ name: 'github', bindingTarget: 'https://github.com', secretFields: ['비밀번호'] });
		expect(resultOf(listed)).toMatchObject({ count: 1, secrets: [{ name: 'github', plainFields: [{ label: '아이디', value: 'sample' }], secretFields: ['비밀번호'] }] });
		expect(JSON.stringify(listed.body)).not.toContain('ciphertext');
	});

	test('is its holder\'s alone, so an administrator lists none of it', async () => {
		const listed = await asAdmin('secret_list');

		expect(resultOf(listed)).toMatchObject({ count: 0, secrets: [] });
	});

	test('sealed to some other key, or bound to a site without https, is refused', async () => {
		const sealing = resultOf(await asSample('secret_sealing_key_get')) as SecretSealing;
		const elsewhere = await asSample('secret_add', await githubSignIn({ ...sealing, sealingKey: await freshSealingKey() }));
		const plainSite = await asSample('secret_add', { ...(await githubSignIn(sealing)), bindingTarget: 'http://github.com' });

		expect(elsewhere.status).toBe(400);
		expect(plainSite.status).toBe(400);
	});

	test('is deleted by its exact name, and a name it never had is refused', async () => {
		const unknown = await asSample('secret_delete', { secretHint: 'gitlab' });
		const deleted = await asSample('secret_delete', { secretHint: 'github' });
		const listed = await asSample('secret_list');

		expect(unknown.status).toBe(404);
		expect(resultOf(deleted)).toMatchObject({ name: 'github' });
		expect(resultOf(listed)).toMatchObject({ count: 0 });
	});
});

describe('a company secret', () => {
	test('is kept by an administrator and listed to them as the company\'s, while a member sees none of it', async () => {
		const sealing = resultOf(await asAdmin('secret_sealing_key_get')) as SecretSealing;

		const kept = await asAdmin('secret_add', await githubSignIn(sealing, SecretOwner.Company));
		const listedToTheAdministrator = await asAdmin('secret_list');
		const listedToTheMember = await asSample('secret_list');

		expect(kept.status).toBe(200);
		expect(resultOf(kept)).toMatchObject({ owner: SecretOwner.Company, name: 'github' });
		expect(resultOf(listedToTheAdministrator)).toMatchObject({ count: 1, secrets: [{ owner: SecretOwner.Company, name: 'github' }] });
		expect(resultOf(listedToTheMember)).toMatchObject({ count: 0 });
	});

	test('is neither kept nor deleted by a member who is no administrator', async () => {
		const sealing = resultOf(await asSample('secret_sealing_key_get')) as SecretSealing;

		const kept = await asSample('secret_add', await githubSignIn(sealing, SecretOwner.Company));
		const deleted = await asSample('secret_delete', { secretHint: 'github', owner: SecretOwner.Company });
		const listed = await asAdmin('secret_list');

		expect(kept.status).toBe(403);
		expect(deleted.status).toBe(403);
		expect(resultOf(listed)).toMatchObject({ count: 1 });
	});

	test('shares its name with an administrator\'s own, so deleting by the name alone asks whose', async () => {
		const sealing = resultOf(await asAdmin('secret_sealing_key_get')) as SecretSealing;
		await asAdmin('secret_add', await githubSignIn(sealing));

		const unsaid = await asAdmin('secret_delete', { secretHint: 'github' });
		const deleted = await asAdmin('secret_delete', { secretHint: 'github', owner: SecretOwner.Company });
		const listed = await asAdmin('secret_list');

		expect(unsaid.status).toBe(400);
		expect(resultOf(deleted)).toMatchObject({ owner: SecretOwner.Company, name: 'github' });
		expect(resultOf(listed)).toMatchObject({ count: 1, secrets: [{ owner: SecretOwner.Requester, name: 'github' }] });
	});
});
