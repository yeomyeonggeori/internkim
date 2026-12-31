import { describe, expect, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import { runToolOverTheRecord } from '$lib/server/public-api/record';
import { attendanceBackdatedAfterMinutes } from '$lib/server/public-api/record/attendance';
import { leavesTaskLabelsUndecided } from '$lib/server/public-api/record/task-labels';
import { taskChildProgressForBoard } from '$lib/server/public-api/record/task-board';

const now = new Date('2026-10-02T12:00:00Z');
const companyRow = {
	id: 'company-1',
	name: 'Example Co',
	country: 'KR',
	locale: 'ko',
	timezone: 'Asia/Seoul',
	currency_code: 'KRW',
	work_locations: [],
	rules: {},
	profile: {},
	profile_image: null,
	task_vocabulary: { businesses: [{ name: 'Core' }], types: [{ name: 'Feature' }] },
	crm_vocabulary: { organization_types: [], pipelines: [{ id: 'sales', name: 'Sales' }] }
};

function memberRow(id: string) {
	return {
		id,
		name: '이샘플',
		email: 'sample@example.com',
		is_admin: true,
		kind: 'human',
		status: 'active',
		job_title: null,
		team_id: null,
		supervisor_id: null,
		phone_number: null,
		joined_at: null,
		departed_on: null,
		timezone: null
	};
}

function makeClient(handler: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
	const requests: { method: string; url: URL; headers: Headers }[] = [];
	const fetcher: typeof fetch = Object.assign(
		async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
			const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
			requests.push({ method: init?.method ?? 'GET', url, headers: new Headers(init?.headers) });
			return handler(url, init);
		},
		{ preconnect() {} }
	);
	return {
		requests,
		caller: createClient('https://record.example.com', 'test-key', {
			auth: { persistSession: false, autoRefreshToken: false },
			global: { fetch: fetcher }
		})
	};
}

describe('targeted record tool queries avoid full-table scans', () => {
	test('task_add filters duplicate checks by title and 10-minute window instead of scanning all company tasks', async () => {
		const taskID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
		const { caller, requests } = makeClient((url) => {
			if (url.pathname.endsWith('/company')) return Response.json(companyRow);
			if (url.pathname.endsWith('/member')) return Response.json([memberRow('member-1')]);
			if (url.pathname.endsWith('/rpc/task_save')) return Response.json(taskID);
			if (url.pathname.endsWith('/task')) {
				if (url.searchParams.get('id') === `eq.${taskID}`) {
					return Response.json({
						id: taskID, parent_task_id: null, title: 'Ship index', status: 'planned', note: null,
						location: null, business: 'Core', type: 'Feature', size: 'M', is_event: false,
						is_whole_day: false, is_open_to_company: false, notify_minutes_before: null,
						starts_at: null, ends_at: null, created_at: now.toISOString(), updated_at: now.toISOString(),
						organization_id: null, opportunity_id: null, contact_id: null, requester_id: 'member-1',
						task_participant: [{ member_id: 'member-1' }], task_deletable: true, task_updatable: true,
						task_last_day: null
					});
				}
				return Response.json([]);
			}
			throw new Error(`unexpected request ${url.pathname}${url.search}`);
		});

		const answer = await runToolOverTheRecord(
			caller, caller, 'member-1', 'task_add',
			{ title: 'Ship index', business: 'Core', type: 'Feature' },
			now, leavesTaskLabelsUndecided
		);

		expect(answer.status).toBe(200);
		const dedupQuery = requests.find((req) => req.url.pathname.endsWith('/task') && !req.url.searchParams.has('id'));
		expect(dedupQuery).toBeDefined();
		expect(dedupQuery!.url.searchParams.get('title')).toBe('eq.Ship index');
		expect(dedupQuery!.url.searchParams.getAll('created_at').sort()).toEqual([
			`gte.${new Date(now.getTime() - 10 * 60 * 1000).toISOString()}`,
			`lte.${new Date(now.getTime() + 10 * 60 * 1000).toISOString()}`
		]);
		expect(dedupQuery!.url.searchParams.has('offset')).toBe(false);
	});

	test('crm_opportunity_list uses embedded task(count) and SQL filters in one query', async () => {
		const orgID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
		const dealID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
		const { caller, requests } = makeClient((url) => {
			if (url.pathname.endsWith('/company')) return Response.json(companyRow);
			if (url.pathname.endsWith('/organization')) {
				return Response.json({
					id: orgID, name: 'Acme', status: 'active', types: [], tags: [], importance: 'normal',
					owner_id: null, address: null, description: null,
					created_at: now.toISOString(), created_by: null, updated_at: now.toISOString(),
					updated_by: null, archived_at: null, archived_by: null
				});
			}
			if (url.pathname.endsWith('/opportunity')) {
				return Response.json([{
					id: dealID, organization_id: orgID, contact_id: null, funding_record_id: null,
					name: 'Renewal', business: null, pipeline_id: 'sales', stage_id: 'waiting',
					stage_position: 0, stage_changed_at: now.toISOString(), owner_id: null,
					amount: null, base_amount: null, importance: 'normal', due_at: null,
					due_time_zone: null, lost_reason: null, description: null,
					created_at: now.toISOString(), created_by: null, updated_at: now.toISOString(),
					updated_by: null, archived_at: null, archived_by: null,
					task: [{ count: 7 }]
				}]);
			}
			throw new Error(`unexpected request ${url.pathname}${url.search}`);
		});

		const answer = await runToolOverTheRecord(
			caller, caller, 'member-1', 'crm_opportunity_list',
			{ organizationHint: orgID, stage: 'waiting' },
			now, leavesTaskLabelsUndecided
		);

		expect(answer.status).toBe(200);
		expect(answer.body).toMatchObject({ result: { count: 1, opportunities: [{ opportunityID: dealID, activityCount: 7 }] } });
		expect(requests.some((req) => req.url.pathname.endsWith('/task'))).toBe(false);
		const oppQuery = requests.find((req) => req.url.pathname.endsWith('/opportunity'));
		expect(oppQuery!.url.searchParams.get('select')).toContain('task(count)');
		expect(oppQuery!.url.searchParams.get('organization_id')).toBe(`eq.${orgID}`);
		expect(oppQuery!.url.searchParams.get('stage_id')).toBe('eq.waiting');
	});

	test('crm_opportunity_update uses exact UUID lookup and single-opportunity HEAD count', async () => {
		const dealID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
		const oppRow = {
			id: dealID, organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', contact_id: null,
			funding_record_id: null, name: 'Old', business: null, pipeline_id: 'sales', stage_id: 'waiting',
			stage_position: 0, stage_changed_at: now.toISOString(), owner_id: null,
			amount: null, base_amount: null, importance: 'normal', due_at: null,
			due_time_zone: null, lost_reason: null, description: null,
			created_at: now.toISOString(), created_by: null, updated_at: now.toISOString(),
			updated_by: null, archived_at: null, archived_by: null
		};
		const { caller, requests } = makeClient((url, init) => {
			if (url.pathname.endsWith('/company')) return Response.json(companyRow);
			if (url.pathname.endsWith('/opportunity')) {
				if (init?.method === 'PATCH') return Response.json([{ ...oppRow, name: 'Renamed' }]);
				return Response.json(oppRow);
			}
			if (url.pathname.endsWith('/task')) {
				return new Response(null, { status: 200, headers: { 'content-range': '*/4' } });
			}
			throw new Error(`unexpected request ${init?.method} ${url.pathname}${url.search}`);
		});

		const answer = await runToolOverTheRecord(
			caller, caller, 'member-1', 'crm_opportunity_update',
			{ opportunityHint: dealID, title: 'Renamed' },
			now, leavesTaskLabelsUndecided
		);

		expect(answer.status).toBe(200);
		expect(answer.body).toMatchObject({ result: { opportunityID: dealID, title: 'Renamed', activityCount: 4 } });
		expect(requests.filter((req) => req.url.pathname.endsWith('/company'))).toHaveLength(1);
		expect(requests.some((req) => req.url.pathname.endsWith('/member'))).toBe(false);
		const countReq = requests.find((req) => req.url.pathname.endsWith('/task'));
		expect(countReq!.method).toBe('HEAD');
		expect(countReq!.url.searchParams.get('opportunity_id')).toBe(`eq.${dealID}`);
		expect(countReq!.headers.get('Prefer')).toContain('count=exact');
	});

	test('crm_activity_save fetches and reads back an activity by exact UUID', async () => {
		const activityID = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
		const activityRow = {
			id: activityID, parent_task_id: null, title: 'Call', status: 'planned', note: 'Follow up',
			location: null, business: 'Core', type: 'Feature', size: 'S', is_event: false,
			is_whole_day: false, is_open_to_company: false, notify_minutes_before: null,
			starts_at: null, ends_at: null, created_at: now.toISOString(), updated_at: now.toISOString(),
			organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', opportunity_id: null, contact_id: null,
			requester_id: 'member-1', task_participant: [{ member_id: 'member-1' }],
			task_deletable: true, task_updatable: true, task_last_day: null
		};
		const { caller, requests } = makeClient((url) => {
			if (url.pathname.endsWith('/company')) return Response.json(companyRow);
			if (url.pathname.endsWith('/member')) return Response.json([memberRow('member-1')]);
			if (url.pathname.endsWith('/rpc/task_save')) return Response.json(activityID);
			if (url.pathname.endsWith('/task')) {
				expect(url.searchParams.get('id')).toBe(`eq.${activityID}`);
				return Response.json(activityRow);
			}
			throw new Error(`unexpected request ${url.pathname}${url.search}`);
		});

		const answer = await runToolOverTheRecord(
			caller, caller, 'member-1', 'crm_activity_save',
			{ activityHint: activityID, note: 'Follow up' },
			now, leavesTaskLabelsUndecided
		);

		expect(answer.status).toBe(200);
		expect(answer.body).toMatchObject({ result: { activityID, isNew: false } });
		expect(requests.filter((req) => req.url.pathname.endsWith('/task')).every((req) => req.url.searchParams.get('id') === `eq.${activityID}`)).toBe(true);
	});

	test('leave_balance only reads the requester and parallelizes member_leave_days + member_leave_remaining', async () => {
		const inFlight = new Set<string>();
		let maxConcurrentBalanceRPCs = 0;
		const { caller, requests } = makeClient(async (url) => {
			if (url.pathname.endsWith('/company')) return Response.json(companyRow);
			if (url.pathname.endsWith('/member')) return Response.json([memberRow('member-1')]);
			if (url.pathname.endsWith('/rpc/leave_accrue_due')) return Response.json({ granted: 0, restated: 0, skipped_without_hire_date: [] });
			if (url.pathname.endsWith('/rpc/leave_in_full')) return Response.json([]);
			if (url.pathname.endsWith('/rpc/member_leave_days') || url.pathname.endsWith('/rpc/member_leave_remaining')) {
				inFlight.add(url.pathname);
				maxConcurrentBalanceRPCs = Math.max(maxConcurrentBalanceRPCs, inFlight.size);
				await new Promise((resolve) => setTimeout(resolve, 10));
				inFlight.delete(url.pathname);
				return Response.json(url.pathname.endsWith('/rpc/member_leave_days') ? 15 : 12);
			}
			throw new Error(`unexpected request ${url.pathname}${url.search}`);
		});

		const answer = await runToolOverTheRecord(
			caller, caller, 'member-1', 'leave_balance',
			{}, now, leavesTaskLabelsUndecided
		);

		expect(answer.status).toBe(200);
		expect(answer.body).toMatchObject({
			result: {
				scope: 'person',
				balances: [{ personID: 'member-1', grantedDays: 15, remainingDays: 12, usedDays: 3, reservedDays: 0 }]
			}
		});
		expect(maxConcurrentBalanceRPCs).toBe(2);
		const memberQuery = requests.find((req) => req.url.pathname.endsWith('/member'));
		expect(memberQuery!.url.searchParams.get('id')).toBe('in.(member-1)');
	});

	test('taskChildProgressForBoard queries multiple parent chunks concurrently', async () => {
		let inFlight = 0;
		let maxInFlight = 0;
		const { caller } = makeClient(async (url) => {
			inFlight += 1;
			maxInFlight = Math.max(maxInFlight, inFlight);
			await new Promise((resolve) => setTimeout(resolve, 10));
			inFlight -= 1;
			const param = url.searchParams.get('parent_task_id') ?? '';
			const ids = param.slice(4, -1).split(',');
			return Response.json([{ id: `child-${ids[0]}`, parent_task_id: ids[0], status: 'completed' }]);
		});

		const parents = Array.from({ length: 205 }, (_, i) => `parent-${i}`);
		const progress = await taskChildProgressForBoard(caller, parents);

		expect(maxInFlight).toBe(3);
		expect(Object.keys(progress)).toHaveLength(3);
		expect(progress['parent-0']).toEqual({ completed: 1, total: 1, percent: 100 });
	});

	test('task_add loads company tasks only once across non-UUID parent and multiple child hints', async () => {
		const savedID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
		const parentID = '11111111-1111-1111-1111-111111111111';
		const child1ID = '22222222-2222-2222-2222-222222222222';
		const child2ID = '33333333-3333-3333-3333-333333333333';
		const makeRow = (id: string, title: string) => ({
			id, parent_task_id: null, title, status: 'planned', note: null,
			location: null, business: 'Core', type: 'Feature', size: 'M', is_event: false,
			is_whole_day: false, is_open_to_company: false, notify_minutes_before: null,
			starts_at: null, ends_at: null, created_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-01T00:00:00Z',
			organization_id: null, opportunity_id: null, contact_id: null, requester_id: 'member-1',
			task_participant: [{ member_id: 'member-1' }], task_deletable: true, task_updatable: true,
			task_last_day: null
		});
		const { caller, requests } = makeClient((url) => {
			if (url.pathname.endsWith('/company')) return Response.json(companyRow);
			if (url.pathname.endsWith('/member')) return Response.json([memberRow('member-1')]);
			if (url.pathname.endsWith('/rpc/task_save_with_children')) return Response.json(savedID);
			if (url.pathname.endsWith('/task')) {
				if (url.searchParams.get('id') === `eq.${savedID}`) return Response.json(makeRow(savedID, 'New parent'));
				if (url.searchParams.has('title')) return Response.json([]);
				return Response.json([
					makeRow(parentID, 'Parent epic'),
					makeRow(child1ID, 'First child'),
					makeRow(child2ID, 'Second child')
				]);
			}
			throw new Error(`unexpected request ${url.pathname}${url.search}`);
		});

		const answer = await runToolOverTheRecord(
			caller, caller, 'member-1', 'task_add',
			{
				title: 'New parent',
				business: 'Core',
				type: 'Feature',
				parentTaskHint: 'Parent epic',
				childTaskHints: ['First child', 'Second child']
			},
			now, leavesTaskLabelsUndecided
		);

		expect(answer.status).toBe(200);
		const companyTaskScans = requests.filter(
			(req) => req.url.pathname.endsWith('/task') && !req.url.searchParams.has('id') && !req.url.searchParams.has('title')
		);
		expect(companyTaskScans).toHaveLength(1);
	});

	test('task_invite reads only the requester so inviterName is populated without reading the whole directory', async () => {
		const invitationID = '11111111-1111-4111-8111-111111111111';
		const { caller, requests } = makeClient((url) => {
			if (url.pathname.endsWith('/member')) return Response.json([memberRow('member-1')]);
			if (url.pathname.endsWith('/rpc/task_invite')) return Response.json(invitationID);
			throw new Error(`unexpected request ${url.pathname}${url.search}`);
		});
		const originalFetch = globalThis.fetch;
		const invitePayloads: unknown[] = [];
		globalThis.fetch = Object.assign(
			async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
				const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
				if (url.pathname === '/auth/v1/invite') {
					invitePayloads.push(JSON.parse(String(init?.body ?? '{}')));
					return Response.json({ id: 'user-guest', email: 'guest@example.com' });
				}
				throw new Error(`unexpected global fetch ${url.href}`);
			},
			{ preconnect() {} }
		);
		try {
			const answer = await runToolOverTheRecord(
				caller, caller, 'member-1', 'task_invite',
				{ email: 'guest@example.com', businesses: ['Core'] },
				now, leavesTaskLabelsUndecided, [],
				{
					environment: {
						SUPABASE_URL: 'https://record.example.com',
						SUPABASE_PUBLISHABLE_KEY: 'pub-key',
						SUPABASE_SECRET_KEY: 'sec-key',
						SUPABASE_JWT_SIGNING_KEY: '{"kty":"oct","k":"secret"}'
					},
					appAddress: 'https://space.example.test'
				},
				undefined, undefined, companyRow
			);
			expect(answer.status).toBe(200);
		} finally {
			globalThis.fetch = originalFetch;
		}
		const memberQuery = requests.find((req) => req.url.pathname.endsWith('/member'));
		expect(memberQuery?.url.searchParams.get('id')).toBe('in.(member-1)');
		expect(requests.some((req) => req.url.pathname.endsWith('/company'))).toBe(false);
		expect(invitePayloads).toEqual([
			{
				email: 'guest@example.com',
				data: { companyName: 'Example Co', inviterName: '이샘플', locale: 'ko' }
			}
		]);
	});

	test('attendanceBackdatedAfterMinutes memoizes per SupabaseClient without leaking across clients', async () => {
		const first = makeClient(() => Response.json(15));
		const second = makeClient(() => Response.json(45));

		expect(await attendanceBackdatedAfterMinutes(first.caller)).toBe(15);
		expect(await attendanceBackdatedAfterMinutes(first.caller)).toBe(15);
		expect(first.requests).toHaveLength(1);

		expect(await attendanceBackdatedAfterMinutes(second.caller)).toBe(45);
		expect(second.requests).toHaveLength(1);
	});
});
