import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { POST: blockedPairsOfTheCompany } = await import('../../src/routes/api/agent/member-block-pairs/+server');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const stamp = Date.now();
const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};
const slug = `member-block-pairs-${stamp}`;
const otherSlug = `member-block-pairs-other-${stamp}`;
const blockingKey = 'a1'.repeat(32);
const blockedKey = 'b2'.repeat(32);
const otherCompanyKey = 'c3'.repeat(32);

let companyID = '';
let otherCompanyID = '';
let hostSession = '';

type Answered = { status: number; body: unknown };

async function pairsAsked(bearer = hostSession): Promise<Answered> {
	const request = new Request('https://intern.example.test/api/agent/member-block-pairs', {
		method: 'POST',
		headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
		body: '{}'
	});
	const event = { request, platform: { env: environment } };
	try {
		const response = await blockedPairsOfTheCompany(event as unknown as Parameters<typeof blockedPairsOfTheCompany>[0]);
		return { status: response.status, body: await response.json() };
	} catch (refusal) {
		return { status: (refusal as { status: number }).status, body: null };
	}
}

async function memberWithKey(company: string, email: string, key?: string): Promise<string> {
	const memberID = await addMember(client, company, email);
	if (key) {
		const updated = await client.from('member').update({ messenger: { buzz: key } }).eq('id', memberID);
		if (updated.error) throw new Error(updated.error.message);
	}
	return memberID;
}

async function block(memberID: string, blockedMemberID: string): Promise<void> {
	const inserted = await client.from('member_block').insert({ member_id: memberID, blocked_member_id: blockedMemberID });
	if (inserted.error) throw new Error(inserted.error.message);
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Member Block Pairs', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	hostSession = (await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, companyID)).session.accessToken;
	const blocking = await memberWithKey(companyID, `${slug}-blocking@example.test`, blockingKey);
	const blocked = await memberWithKey(companyID, `${slug}-blocked@example.test`, blockedKey);
	const keyless = await memberWithKey(companyID, `${slug}-keyless@example.test`);
	await block(blocking, blocked);
	await block(blocked, keyless);

	const other = await provisionCompany(
		client,
		{ name: 'Member Block Pairs Other', slug: otherSlug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${otherSlug}-admin@example.test`
	);
	otherCompanyID = other.companyID;
	const otherBlocking = await memberWithKey(otherCompanyID, `${otherSlug}-blocking@example.test`, otherCompanyKey);
	const otherBlocked = await memberWithKey(otherCompanyID, `${otherSlug}-blocked@example.test`, 'd4'.repeat(32));
	await block(otherBlocking, otherBlocked);
}, networkHookTimeout);

afterAll(async () => {
	await client.from('company').delete().in('id', [companyID, otherCompanyID]);
}, networkHookTimeout);

describe('the company computer reads every blocked pair of its company', () => {
	test('answers each block by the two messenger keys, leaving out a member without one and other companies', async () => {
		const answered = await pairsAsked();

		expect(answered.status).toBe(200);
		expect(answered.body).toEqual({ pairs: [{ blockingKey, blockedKey }] });
	});

	test('refuses a caller who does not hold the company computer credential', async () => {
		expect((await pairsAsked('ik_not-a-host-credential')).status).toBe(403);
	});
});
