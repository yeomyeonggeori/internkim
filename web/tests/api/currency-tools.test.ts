import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { answerAsFrankfurter, standInRateDate } from '../support/exchange-rate-stand-in';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';

const plane = { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey };

mock.module('$env/dynamic/private', () => ({ env: plane }));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `currency-tools-${Date.now()}`;
const rates = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerAsFrankfurter });
const silentSource = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('down', { status: 503 }) });

let companyID = '';
let sampleID = '';
let sample: ReturnType<typeof asMember>;

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Currency Tools Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	const email = `${slug}-sample@example.test`;
	sampleID = await addMember(client, companyID, email);
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user!.id, status: 'active' }).eq('id', sampleID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, sampleID);
	sample = asMember({ projectURL, publishableKey }, session.accessToken);
}, networkHookTimeout);

afterAll(async () => {
	await Promise.all([rates.stop(true), silentSource.stop(true)]);
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function asSample(name: string, input: Record<string, unknown> = {}, source = rates) {
	const place = { environment: { ...plane, FRANKFURTER_URL: `http://127.0.0.1:${source.port}/v2` }, appAddress: 'http://localhost:5173' };
	return heldToTheContract(name, await runToolOverTheRecord(sample, client, sampleID, name, input, new Date(), leavesTaskLabelsUndecided, [], place));
}

describe('an amount in another currency', () => {
	test('is answered with the rate and the day it was published', async () => {
		const answered = await asSample('currency_conversion_get', { amount: 10, from: 'USD', to: 'KRW' });

		expect(answered.body).toMatchObject({
			result: { amount: { amount: 15000, currency: 'KRW' }, rate: 1500, asOf: standInRateDate }
		});
	});

	test('is refused for a code nobody publishes a rate for, and for one that is not a code', async () => {
		const unpublished = await asSample('currency_conversion_get', { amount: 10, from: 'USD', to: 'XXX' });

		expect(unpublished.status).toBe(400);
		expect(unpublished.body).toMatchObject({ error: expect.stringContaining('XXX') });
		expect((await asSample('currency_conversion_get', { amount: 10, from: 'usd', to: 'KRW' })).status).toBe(400);
		expect((await asSample('currency_conversion_get', { amount: -1, from: 'USD', to: 'KRW' })).status).toBe(400);
	});
});

test('the currencies are listed by code', async () => {
	const answered = await asSample('currency_list');

	expect(answered.body).toMatchObject({ result: { currencies: [{ code: 'EUR' }, { code: 'GBP' }, { code: 'JPY' }, { code: 'KRW' }, { code: 'USD' }] } });
});

test('a source of rates that does not answer is said to be the reason', async () => {
	const answered = await asSample('currency_list', {}, silentSource);

	expect(answered.status).toBe(502);
	expect(answered.body).toMatchObject({ errorCode: 'exchange_rates_unavailable' });
});
