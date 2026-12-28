import { describe, expect, mock, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import { requestOfAScheduledJob } from '../support/a-scheduled-job';
import { projectURL, serviceRoleKey } from '../support/supabase-environment';

const environment = { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey };

mock.module('$env/dynamic/private', () => ({ env: environment }));

const { callingScheduledJob } = await import('../../src/lib/server/scheduled-job-request');
const unclosedShifts = 'https://app.example.test/api/agent/unclosed-shifts';

async function refusalStatusOf(request: Request): Promise<number> {
	try {
		await callingScheduledJob(request, environment);
	} catch (refusal) {
		if (isHttpError(refusal)) return refusal.status;
		throw refusal;
	}
	return 200;
}

async function changed(change: { headers?: Record<string, string>; body?: string; url?: string }): Promise<Request> {
	const signed = await requestOfAScheduledJob(unclosedShifts, { shifts: 'all' });
	return new Request(change.url ?? signed.url, {
		method: 'POST',
		headers: { ...Object.fromEntries(signed.headers), ...change.headers },
		body: change.body ?? (await signed.text())
	});
}

describe('callingScheduledJob', () => {
	test('lets in what the record signed, and leaves its body to be read', async () => {
		const request = await requestOfAScheduledJob(unclosedShifts, { shifts: '모두' });
		const { error } = await (await callingScheduledJob(request, environment)).from('company').select('id').limit(1);
		expect(error).toBeNull();
		expect(await request.text()).toBe('{"shifts": "모두"}');
	});

	test('tells a request without a signature that it carries none', async () => {
		expect(await refusalStatusOf(new Request(unclosedShifts, { method: 'POST' }))).toBe(401);
	});

	test('refuses a signature for another body, another job, another time or by another hand', async () => {
		const elsewhere = 'https://app.example.test/api/stripe/seats';
		const anHourAgo = String(Math.floor(Date.now() / 1000) - 3600);
		expect(await refusalStatusOf(await changed({ body: '{"shifts": "none"}' }))).toBe(403);
		expect(await refusalStatusOf(await changed({ url: elsewhere }))).toBe(403);
		expect(await refusalStatusOf(await changed({ headers: { 'webhook-timestamp': anHourAgo } }))).toBe(403);
		expect(await refusalStatusOf(await changed({ headers: { 'webhook-signature': `v1,${btoa('forged')}` } }))).toBe(403);
	});
});
