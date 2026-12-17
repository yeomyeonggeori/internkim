import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

mock.module('$env/dynamic/private', () => ({ env: environment }));

const { GET: readPluginsAsHost } = await import('../../src/routes/api/agent/plugins/+server');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const stamp = Date.now();
const companyIDs: string[] = [];
const repository = 'https://git.example.com/plugins';

let hostSession = '';

async function aCompany(label: string): Promise<string> {
	const slug = `agent-plugins-${label}-${stamp}`;
	const provisioned = await provisionCompany(
		client,
		{ name: `Agent plugins ${label}`, slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyIDs.push(provisioned.companyID);
	return provisioned.companyID;
}

async function install(companyID: string, name: string, commit: string, path: string): Promise<void> {
	const { error } = await client.from('company_plugin').insert({ company_id: companyID, name, repository, commit, path });
	if (error) throw new Error(error.message);
}

beforeAll(async () => {
	const hosted = await aCompany('hosted');
	const elsewhere = await aCompany('elsewhere');
	hostSession = (await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, hosted)).session.accessToken;
	await install(hosted, 'google-workspace', 'a'.repeat(40), 'plugins/google-workspace');
	await install(hosted, 'calendar-kit', 'b'.repeat(40), '');
	await install(elsewhere, 'another-company-kit', 'c'.repeat(40), '');
}, networkHookTimeout);

afterAll(async () => {
	for (const companyID of companyIDs) await client.from('company').delete().eq('id', companyID);
}, networkHookTimeout);

test('a host reads where each plugin its company installed is checked out from, and nothing of another company', async () => {
	const request = new Request('https://intern.example.test/api/agent/plugins', {
		headers: { authorization: `Bearer ${hostSession}` }
	});
	const response = await readPluginsAsHost({ request, platform: { env: environment } } as unknown as Parameters<
		typeof readPluginsAsHost
	>[0]);

	const answered: unknown = await response.json();

	expect(response.status).toBe(200);
	expect(answered).toEqual({
		plugins: [
			{ name: 'calendar-kit', repository, commit: 'b'.repeat(40), path: '' },
			{ name: 'google-workspace', repository, commit: 'a'.repeat(40), path: 'plugins/google-workspace' }
		]
	});
});
