import { describe, expect, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import { runToolOverTheRecord } from '$lib/server/public-api/record';
import { leavesTaskLabelsUndecided } from '$lib/server/public-api/record/task-labels';

function settingsRecord() {
	const paths: string[] = [];
	const request: typeof fetch = Object.assign(async (input: Parameters<typeof fetch>[0]) => {
		const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
		paths.push(url.pathname);
		if (url.pathname.endsWith('/company')) return Response.json({
			id: 'company', name: 'Example Co', country: 'KR', locale: 'ko', timezone: 'Asia/Seoul',
			currency_code: 'KRW', work_locations: [], rules: {}, profile: {},
			profile_image: 'company/picture.png', task_vocabulary: {}, crm_vocabulary: { organization_types: [], pipelines: [] }
		});
		if (url.pathname.includes('/object/sign/')) return Response.json({ signedURL: '/object/sign/asset/company/picture.png?token=sample' });
		throw new Error(`unexpected settings dependency ${url.pathname}`);
	}, { preconnect() {} });
	const caller = createClient('https://record.example.com', 'test-key', {
		auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: request }
	});
	return { caller, paths };
}

describe('settings-only read dependencies', () => {
	test('timezone/settings reads fetch company once and need neither the people directory nor a signed image', async () => {
		const { caller, paths } = settingsRecord();
		const answer = await runToolOverTheRecord(caller, caller, 'member', 'company_settings_get',
			{ includeProfileImage: false }, new Date('2026-10-02'), leavesTaskLabelsUndecided);
		expect(answer.status).toBe(200);
		expect(answer.body).toMatchObject({ result: { timeZone: 'Asia/Seoul', currencyCode: 'KRW', profileImageURL: null } });
		expect(paths).toEqual(['/rest/v1/company']);
	});

	test('existing callers still receive their signed profile image with a single company read', async () => {
		const { caller, paths } = settingsRecord();
		const answer = await runToolOverTheRecord(caller, caller, 'member', 'company_settings_get',
			{}, new Date('2026-10-02'), leavesTaskLabelsUndecided);
		expect(answer.status).toBe(200);
		expect(paths.filter(path => path.endsWith('/company'))).toHaveLength(1);
		expect(paths.some(path => path.includes('/object/sign/'))).toBe(true);
		expect(paths.some(path => path.endsWith('/member'))).toBe(false);
	});

	for (const tool of ['company_holiday_list', 'attendance_leave_policy_get', 'crm_vocabulary_get']) {
		test(`${tool} reuses the context company row and skips the people directory`, async () => {
			const { caller, paths } = settingsRecord();
			const answer = await runToolOverTheRecord(caller, caller, 'member', tool,
				{}, new Date('2026-10-02'), leavesTaskLabelsUndecided);
			expect(answer.status).toBe(200);
			expect(paths).toEqual(['/rest/v1/company']);
		});
	}

	test('person_list fetches company, members, and teams concurrently in one batch', async () => {
		const inFlight = new Set<string>();
		let maxConcurrent = 0;
		const request: typeof fetch = Object.assign(async (input: Parameters<typeof fetch>[0]) => {
			const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
			inFlight.add(url.pathname);
			maxConcurrent = Math.max(maxConcurrent, inFlight.size);
			await new Promise((resolve) => setTimeout(resolve, 10));
			inFlight.delete(url.pathname);
			if (url.pathname.endsWith('/company')) return Response.json({
				id: 'company', name: 'Example Co', country: 'KR', locale: 'ko', timezone: 'Asia/Seoul',
				currency_code: 'KRW', work_locations: [], rules: {}, profile: {},
				profile_image: null, task_vocabulary: {}, crm_vocabulary: {}
			});
			if (url.pathname.endsWith('/member')) return Response.json([]);
			if (url.pathname.endsWith('/team')) return Response.json([]);
			throw new Error(`unexpected dependency ${url.pathname}`);
		}, { preconnect() {} });
		const caller = createClient('https://record.example.com', 'test-key', {
			auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: request }
		});
		const answer = await runToolOverTheRecord(caller, caller, 'member', 'person_list',
			{}, new Date('2026-10-02'), leavesTaskLabelsUndecided);
		expect(answer.status).toBe(200);
		expect(maxConcurrent).toBe(3);
	});

	test('skips /rest/v1/company completely when callingMember already resolved the company row', async () => {
		const resolvedCompany = {
			id: 'company', name: 'Example Co', country: 'KR', locale: 'ko', timezone: 'Asia/Seoul',
			currency_code: 'KRW', work_locations: [], rules: {}, profile: {},
			profile_image: 'company/picture.png', task_vocabulary: {}, crm_vocabulary: { organization_types: [], pipelines: [] }
		};
		const { caller, paths } = settingsRecord();
		for (const [tool, input] of [
			['company_settings_get', { includeProfileImage: false }],
			['company_holiday_list', {}],
			['attendance_leave_policy_get', {}],
			['crm_vocabulary_get', {}]
		] as const) {
			const answer = await runToolOverTheRecord(
				caller, caller, 'member', tool, input, new Date('2026-10-02'),
				leavesTaskLabelsUndecided, [], undefined, undefined, undefined, resolvedCompany
			);
			expect(answer.status).toBe(200);
		}
		expect(paths).toEqual([]);
	});
});
