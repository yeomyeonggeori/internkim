import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { SQL } from 'bun';
import { isHttpError } from '@sveltejs/kit';
import { controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { localDatabaseURL } from '../../../supabase/scripts/local-database-url';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, serviceRoleKey, signingKey } from '../support/supabase-environment';

const environment = { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey };
mock.module('$env/dynamic/private', () => ({ env: environment }));
const { POST: recordChanged } = await import('../../src/routes/api/agent/record-changed/+server');

const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `record-changed-${Date.now()}`;
let jobSecret = '';
let hostSession = '';

beforeAll(async () => {
	const database = new SQL(localDatabaseURL);
	const [row] = await database`select decrypted_secret from vault.decrypted_secrets where name = 'scheduled_job_secret'`;
	await database.close();
	jobSecret = row.decrypted_secret;
	const company = await provisionCompany(client, { name: 'Tasks Written', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' }, `${slug}-admin@example.test`);
	hostSession = (await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, company.companyID)).session.accessToken;
});

afterAll(async () => {
	await client.from('company').delete().eq('slug', slug);
});

async function statusOfRecordChanged(bearer: string, body: unknown): Promise<number> {
	const request = new Request('https://app.example.test/api/agent/record-changed', {
		method: 'POST',
		headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	try {
		const answered = await recordChanged({ request, platform: { env: environment } } as never);
		return answered.status;
	} catch (refusal) {
		if (isHttpError(refusal)) return refusal.status;
		throw refusal;
	}
}

describe('what the record changed, as its jobs tell the app', () => {
	test('is refused from a company host, which is not the record', async () => {
		expect(await statusOfRecordChanged(hostSession, { companyIDs: [crypto.randomUUID()], subjects: ['task'] })).toBe(403);
	});

	test('names the companies and what in them changed', async () => {
		expect(await statusOfRecordChanged(jobSecret, { companyIDs: [], subjects: ['task'] })).toBe(400);
		expect(await statusOfRecordChanged(jobSecret, { companyIDs: ['not-a-company'], subjects: ['task'] })).toBe(400);
		expect(await statusOfRecordChanged(jobSecret, { companyIDs: [crypto.randomUUID()], subjects: ['weather'] })).toBe(400);
	});

	test('cannot be passed on by an app that names no gateway', async () => {
		expect(await statusOfRecordChanged(jobSecret, { companyIDs: [crypto.randomUUID()], subjects: ['task'] })).toBe(503);
	});
});
