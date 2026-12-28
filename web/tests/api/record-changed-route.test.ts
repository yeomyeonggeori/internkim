import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import { controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { requestOfAScheduledJob } from '../support/a-scheduled-job';
import { projectURL, serviceRoleKey, signingKey } from '../support/supabase-environment';

const environment = { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey };
mock.module('$env/dynamic/private', () => ({ env: environment }));
const { POST: recordChanged } = await import('../../src/routes/api/agent/record-changed/+server');

const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `record-changed-${Date.now()}`;
let hostSession = '';

beforeAll(async () => {
	const company = await provisionCompany(client, { name: 'Tasks Written', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' }, `${slug}-admin@example.test`);
	hostSession = (await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, company.companyID)).session.accessToken;
});

afterAll(async () => {
	await client.from('company').delete().eq('slug', slug);
});

const address = 'https://app.example.test/api/agent/record-changed';

async function statusOfRecordChanged(body: unknown): Promise<number> {
	return await statusOf(await requestOfAScheduledJob(address, body));
}

async function statusOf(request: Request): Promise<number> {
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
		const asked = new Request(address, {
			method: 'POST',
			headers: { Authorization: `Bearer ${hostSession}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ companyIDs: [crypto.randomUUID()], subjects: ['task'] })
		});
		expect(await statusOf(asked)).toBe(401);
	});

	test('names the companies and what in them changed', async () => {
		expect(await statusOfRecordChanged({ companyIDs: [], subjects: ['task'] })).toBe(400);
		expect(await statusOfRecordChanged({ companyIDs: ['not-a-company'], subjects: ['task'] })).toBe(400);
		expect(await statusOfRecordChanged({ companyIDs: [crypto.randomUUID()], subjects: ['weather'] })).toBe(400);
	});

	test('cannot be passed on by an app that names no gateway', async () => {
		expect(await statusOfRecordChanged({ companyIDs: [crypto.randomUUID()], subjects: ['task'] })).toBe(503);
	});
});
