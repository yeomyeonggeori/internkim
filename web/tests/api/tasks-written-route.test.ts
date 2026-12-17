import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { SQL } from 'bun';
import { isHttpError } from '@sveltejs/kit';
import { controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { localDatabaseURL } from '../../../supabase/scripts/local-database-url';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, serviceRoleKey, signingKey } from '../support/supabase-environment';

const environment = { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey };
mock.module('$env/dynamic/private', () => ({ env: environment }));
const { POST: tasksWritten } = await import('../../src/routes/api/agent/tasks-written/+server');

const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `tasks-written-${Date.now()}`;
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

async function statusOfTasksWritten(bearer: string, body: unknown): Promise<number> {
	const request = new Request('https://app.example.test/api/agent/tasks-written', {
		method: 'POST',
		headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	try {
		const answered = await tasksWritten({ request, platform: { env: environment } } as never);
		return answered.status;
	} catch (refusal) {
		if (isHttpError(refusal)) return refusal.status;
		throw refusal;
	}
}

describe('tasks written, as the record tells the app', () => {
	test('are refused from a company host, which is not the record', async () => {
		expect(await statusOfTasksWritten(hostSession, { companyIDs: [crypto.randomUUID()] })).toBe(403);
	});

	test('name the companies they were written in', async () => {
		expect(await statusOfTasksWritten(jobSecret, { companyIDs: [] })).toBe(400);
		expect(await statusOfTasksWritten(jobSecret, { companyIDs: ['not-a-company'] })).toBe(400);
	});

	test('cannot be passed on by an app that names no gateway', async () => {
		expect(await statusOfTasksWritten(jobSecret, { companyIDs: [crypto.randomUUID()] })).toBe(503);
	});
});
