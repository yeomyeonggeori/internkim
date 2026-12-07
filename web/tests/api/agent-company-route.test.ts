import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { GET: readCompanyAsHost } = await import('../../src/routes/api/agent/company/+server');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const stamp = Date.now();
const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

let companyID = '';
let hostSession = '';

async function companyAnsweredToTheHost(): Promise<Record<string, unknown>> {
	const request = new Request('https://intern.example.test/api/agent/company', {
		headers: { authorization: `Bearer ${hostSession}` }
	});
	const response = await readCompanyAsHost({ request, platform: { env: environment } } as unknown as Parameters<
		typeof readCompanyAsHost
	>[0]);
	expect(response.status).toBe(200);
	return ((await response.json()) as { company: Record<string, unknown> }).company;
}

beforeAll(async () => {
	const slug = `agent-company-${stamp}`;
	const provisioned = await provisionCompany(
		client,
		{ name: 'Agent company', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	hostSession = (await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, companyID)).session.accessToken;
}, networkHookTimeout);

afterAll(async () => {
	if (companyID) await client.from('company').delete().eq('id', companyID);
}, networkHookTimeout);

describe('the company a host reads', () => {
	test('carries no model rule when the company has none', async () => {
		const company = await companyAnsweredToTheHost();
		expect(company.name).toBe('Agent company');
		expect(company.timezone).toBe('Asia/Seoul');
		expect(company.modelRules).toEqual([]);
	});

	test('carries every model rule by name, each with only the fields its kind has', async () => {
		const { data, error } = await client
			.from('company_model_rule')
			.insert([
				{ company_id: companyID, name: '프로젝트 번호', matcher: 'regex', pattern: 'PRJ-[0-9]{4}', action: 'mask' },
				{ company_id: companyID, name: '계약 금액', matcher: 'jev', description: '미공개 계약 금액', action: 'block' }
			])
			.select('id, name');
		if (error) throw new Error(error.message);
		const idOf = (name: string) => data.find((rule) => rule.name === name)?.id;

		expect((await companyAnsweredToTheHost()).modelRules).toEqual([
			{ id: idOf('계약 금액'), name: '계약 금액', matcher: 'jev', description: '미공개 계약 금액', action: 'block' },
			{ id: idOf('프로젝트 번호'), name: '프로젝트 번호', matcher: 'regex', pattern: 'PRJ-[0-9]{4}', action: 'mask' }
		]);
	});
});
