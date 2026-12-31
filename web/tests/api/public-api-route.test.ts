import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { z } from 'zod';
import { createClient } from '@supabase/supabase-js';
import {
	addMember,
	asMember,
	controlPlane,
	issuePersonalAccessToken,
	provisionCompany,
	sessionForMember,
} from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { createOpenApiDocument } from '../../../docs/web/app/lib/openapi';
import { savedAttendanceEventSchema } from '../../src/lib/attendance/recorded-attendance';
import { taskBoardResultSchema } from '../../src/lib/server/public-api/catalog/tools';
import { taskWeekOfDate } from '../../src/lib/task/task-week-code';
import { sidewaysPhonePhoto } from '../../../.dependency/blueclaw/chatd/tests/fixtures/tagged-pictures.ts';
import { createMockFetch } from '../unit/test-fetch';
import { moveAttendanceEarlier } from '../support/move-attendance-earlier';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { GET: listTokens } = await import('../../src/routes/api/v1/tokens/+server');
const { POST: mintToken, DELETE: revokeToken } = await import('../../src/routes/api/v1/token/+server');
const { fallback: reachTheAPI } = await import('../../src/routes/api/v1/[...path]/+server');
const { POST: reachMCP } = await import('../../src/routes/api/v1/mcp/+server');
const { POST: reachReadOnlyMCP } = await import('../../src/routes/api/v1/mcp/read-only/+server');
const { POST: resetPassword } = await import('../../src/routes/api/member/password-reset/+server');
const { POST: removeMember } = await import('../../src/routes/api/member/remove/+server');
const { POST: invitePerson } = await import('../../src/routes/api/member/invite/+server');
const { GET: readDataRoom } = await import('../../src/routes/api/v1/data-room/[companyID]/+server');
const { GET: readDataRoomLink, POST: unlockDataRoomLink } = await import('../../src/routes/api/v1/data-room/links/[linkID]/+server');
const { GET: previewDataRoomCircle } = await import('../../src/routes/api/v1/data-room/preview/[circleID]/+server');
const { GET: readDataRoomCompany } = await import('../../src/routes/api/v1/data-room/company/+server');
const { GET: findPublicDataRoom } = await import('../../src/routes/api/v1/data-room/public/[slug]/+server');
const { GET: readWebsitePreview } = await import('../../src/routes/api/v1/data-room/[companyID]/website-preview/+server');
const { POST: acceptTaskInvitation } = await import('../../src/routes/api/v1/tasks/invitations/[invitationID]/+server');
const { GET: readSharedTasks } = await import('../../src/routes/api/v1/tasks/shared/[companyID]/+server');
const { GET: readPersonPicture } = await import('../../src/routes/api/v1/people/[personID]/picture/+server');
const { POST: askChatCompletions } = await import('../../src/routes/api/v1/chat/completions/+server');
const { POST: askMessages } = await import('../../src/routes/api/v1/messages/+server');
const { POST: askResponses } = await import('../../src/routes/api/v1/responses/+server');
const { GET: listModels } = await import('../../src/routes/api/v1/models/+server');

const modelGatewayRoutes: Record<string, (event: { request: Request; platform: undefined }) => Promise<Response>> = {
	'/chat/completions': (event) => Promise.resolve(askChatCompletions(event as unknown as Parameters<typeof askChatCompletions>[0])),
	'/messages': (event) => Promise.resolve(askMessages(event as unknown as Parameters<typeof askMessages>[0])),
	'/responses': (event) => Promise.resolve(askResponses(event as unknown as Parameters<typeof askResponses>[0])),
	'/models': (event) => Promise.resolve(listModels(event as unknown as Parameters<typeof listModels>[0]))
};
const { POST: sendEmail } = await import('../../src/routes/api/v1/emails/+server');
const { POST: sendEmailBatch } = await import('../../src/routes/api/v1/emails/batch/+server');
const { GET: readEmail } = await import('../../src/routes/api/v1/emails/[id]/+server');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `public-api-${Date.now()}`;

let companyID = '';
let memberID = '';
let adminMemberID = '';
let holdersToken = '';
let readersToken = '';
let departedToken = '';
let sessionToken = '';
let administratorsToken = '';
let administratorsSession = '';
let administratorSession = '';
let dataRoomLinkID = '';
let dataRoomLinkCookie = '';

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Public API Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;

	const { data: administrator } = await client.auth.admin.createUser({
		email: `${slug}-admin@example.test`,
		email_confirm: true
	});
	await client
		.from('member')
		.update({ user_id: administrator.user!.id, status: 'active' })
		.eq('id', provisioned.adminMemberID);
	adminMemberID = provisioned.adminMemberID;
	administratorsToken = await issuePersonalAccessToken(client, provisioned.adminMemberID, 'administrator', 'delete');
	administratorsSession = await sessionOf(provisioned.adminMemberID);

	memberID = await addMember(client, companyID, `${slug}-holder@example.test`);

	const { data: account } = await client.auth.admin.createUser({
		email: `${slug}-holder@example.test`,
		email_confirm: true
	});
	await client.from('member').update({ user_id: account.user!.id, status: 'active' }).eq('id', memberID);

	holdersToken = await issuePersonalAccessToken(client, memberID, 'holder', 'delete');
	readersToken = await issuePersonalAccessToken(client, memberID, 'reader', 'read');

	const departedID = await addMember(client, companyID, `${slug}-departed@example.test`);
	departedToken = await issuePersonalAccessToken(client, departedID, 'departed', 'delete');
	await client.from('member').update({ status: 'departed' }).eq('id', departedID);

	sessionToken = await sessionOf(memberID);
	administratorSession = (await sessionForMember({ projectURL, serviceRoleKey, signingKey }, provisioned.adminMemberID)).accessToken;
	const administratorCaller = asMember({ projectURL, publishableKey }, administratorSession);
	const link = await administratorCaller.rpc('data_room_link_create', {
		target_company: companyID, circle_id: 'investor', label: 'Sample investor review', access_code: '123456'
	});
	if (link.error) throw new Error(link.error.message);
	dataRoomLinkID = z.string().uuid().parse(link.data);
	const request = asking(`/data-room/links/${dataRoomLinkID}`, null, {
		method: 'POST', headers: { Origin: 'https://space.example.test', 'Content-Type': 'application/json' },
		body: JSON.stringify({ accessCode: '123456', noticeVersion: '1' })
	});
	const opened = await unlockDataRoomLink({ request, url: new URL(request.url), params: { linkID: dataRoomLinkID },
		platform: undefined, cookies: { get: () => undefined, set: (_name, value) => { dataRoomLinkCookie = value; } },
		getClientAddress: () => '127.0.0.1' });
	expect(opened.status).toBe(200);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

function asking(path: string, token: string | null, options: RequestInit = {}): Request {
	const headers = token ? { Authorization: `Bearer ${token}`, ...options.headers } : options.headers;
	return new Request(`https://space.example.test/api/v1${path}`, { ...options, headers });
}

type RouteAnswer = { status: number; body: unknown };

function previewAs(token: string, circleID: string, query = ''): Promise<RouteAnswer> {
	const request = asking(`/data-room/preview/${circleID}${query}`, token);
	return answerOf(() => Promise.resolve(previewDataRoomCircle({ request, url: new URL(request.url),
		params: { circleID }, platform: undefined } as Parameters<typeof previewDataRoomCircle>[0])));
}

function acceptTaskInvitationAs(token: string, invitationID: string): Promise<RouteAnswer> {
	const request = asking(`/tasks/invitations/${invitationID}`, token, { method: 'POST' });
	return answerOf(() => Promise.resolve(acceptTaskInvitation({ request, url: new URL(request.url),
		params: { invitationID }, platform: undefined } as Parameters<typeof acceptTaskInvitation>[0])));
}

function sharedTasksAs(token: string): Promise<RouteAnswer> {
	const request = asking(`/tasks/shared/${companyID}`, token);
	return answerOf(() => Promise.resolve(readSharedTasks({ request, url: new URL(request.url),
		params: { companyID }, platform: undefined } as Parameters<typeof readSharedTasks>[0])));
}

function companyAs(token: string): Promise<RouteAnswer> {
	const request = asking('/data-room/company', token);
	return answerOf(() => Promise.resolve(readDataRoomCompany({ request, url: new URL(request.url),
		params: {}, platform: undefined } as Parameters<typeof readDataRoomCompany>[0])));
}

async function answerOf(handler: () => Promise<Response>): Promise<RouteAnswer> {
	try {
		const response = await handler();
		return { status: response.status, body: await response.json() };
	} catch (thrown) {
		const refusal = thrown as { status?: number; body?: unknown };
		if (typeof refusal.status !== 'number') throw thrown;
		return { status: refusal.status, body: refusal.body };
	}
}

function reach(
	path: string,
	token: string | null,
	options: RequestInit = {},
	backgroundWork?: (work: Promise<unknown>) => void
): Promise<RouteAnswer> {
	const request = asking(path, token, options);
	const url = new URL(request.url);
	return answerOf(() =>
		Promise.resolve(
			reachTheAPI({
				request,
				url,
				params: { path: path.replace(/^\//, '').split('?')[0] },
				platform: backgroundWork ? { context: { waitUntil: backgroundWork } } : undefined
			} as unknown as Parameters<typeof reachTheAPI>[0])
		)
	);
}

function tokens(token: string): Promise<RouteAnswer> {
	const request = asking('/tokens', token);
	return answerOf(() =>
		Promise.resolve(listTokens({ request, platform: undefined } as unknown as Parameters<typeof listTokens>[0]))
	);
}

function mint(token: string, body: unknown): Promise<RouteAnswer> {
	const request = asking('/token', token, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	return answerOf(() =>
		Promise.resolve(mintToken({ request, platform: undefined } as unknown as Parameters<typeof mintToken>[0]))
	);
}

function revoke(token: string, name: string): Promise<RouteAnswer> {
	const request = asking(`/token?name=${encodeURIComponent(name)}`, token, { method: 'DELETE' });
	return answerOf(() =>
		Promise.resolve(
			revokeToken({
				request,
				url: new URL(request.url),
				platform: undefined
			} as unknown as Parameters<typeof revokeToken>[0])
		)
	);
}

function websitePreviewAs(token: string | null): Promise<RouteAnswer> {
	const request = asking(`/data-room/${companyID}/website-preview`, token);
	return answerOf(() => Promise.resolve(readWebsitePreview({ request, url: new URL(request.url),
		params: { companyID }, platform: undefined } as Parameters<typeof readWebsitePreview>[0])));
}

function invoke(name: string, token: string | null, input: unknown): Promise<RouteAnswer> {
	return reach(`/tools/${name}/invoke`, token, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ input })
	});
}

function preview(name: string, token: string, input: unknown): Promise<RouteAnswer> {
	return reach(`/tools/${name}/target`, token, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ input })
	});
}

function messageOf(answered: RouteAnswer): string {
	const body = answered.body as { message?: string; error?: string };
	return body.error ?? body.message ?? '';
}

describe('a call that names nobody', () => {
	test('is refused without a bearer, and with one nobody holds', async () => {
		expect((await reach('/tools', null)).status).toBe(401);
		expect((await reach('/tools', 'ik_nobody')).status).toBe(401);
	});
});

describe('clocking attendance', () => {
	test('records through the one tool path and returns before its announcement completes', async () => {
		const originalFetch = globalThis.fetch;
		const backgroundWork: Promise<unknown>[] = [];
		let finishAnnouncement: (() => void) | undefined;
		globalThis.fetch = createMockFetch(async (input, options) => {
			const url = new URL(input instanceof Request ? input.url : String(input));
			if (url.pathname === '/functions/v1/announce-attendance') {
				await new Promise<void>((resolve) => { finishAnnouncement = resolve; });
				return Response.json({ told: 0, reached: 0 });
			}
			return originalFetch(input, options);
		});
		try {
			const answered = await reach('/tools/attendance_add/invoke', sessionToken, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ input: { kind: 'clock_in' } })
			}, (work) => backgroundWork.push(work));
			expect(answered.status).toBe(200);
			expect(backgroundWork).toHaveLength(2);
			expect(answered.body).not.toHaveProperty('notified');
			const event = savedAttendanceEventSchema.parse(
				Reflect.get(Reflect.get(Object(answered.body), 'result'), 'event')
			);
			expect(event.personID).toBe(memberID);
			expect(event.kind).toBe('clock_in');
			const saved = await client.from('attendance').select('occurred_at, location').eq('id', event.id).single();
			expect(saved.error).toBeNull();
			expect(event.occurredAt).toBe(saved.data?.occurred_at);
			expect(event.location).toBe(saved.data?.location);
		} finally {
			finishAnnouncement?.();
			await Promise.all(backgroundWork);
			globalThis.fetch = originalFetch;
		}
	});

	test('keeps user-token permissions and stores the API key holder as the owner', async () => {
		expect((await invoke('attendance_add', readersToken, { kind: 'clock_out' })).status).toBe(403);
		expect((await invoke('attendance_add', departedToken, { kind: 'clock_out' })).status).toBe(403);
		expect((await invoke('attendance_add', 'invalid-session', { kind: 'clock_out' })).status).toBe(401);
		await moveAttendanceEarlier(client, memberID, 2);
		const answered = await invoke('attendance_add', holdersToken, { kind: 'clock_out' });
		expect(answered.status).toBe(200);
		expect(answered.body).toMatchObject({
			result: { status: 'added', event: { personID: memberID, kind: 'clock_out', location: null } }
		});
		const refused = await invoke('attendance_add', holdersToken, { kind: 'clock_out' });
		expect(refused.status).toBe(422);
		expect(refused.body).toMatchObject({ errorCode: 'record_refused', failureStage: 'execution', retryable: false, safeRetry: true });
	});

	test('is refused for the token it does not carry before its body is read', async () => {
		const answered = await reach('/tools/attendance_add/invoke', null, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ input: { kind: 'clocking_in' } })
		});
		expect(answered.status).toBe(401);
	});

	test('serializes simultaneous clock-ins into one saved record', async () => {
		const answers = await Promise.all([
			invoke('attendance_add', sessionToken, { kind: 'clock_in' }),
			invoke('attendance_add', sessionToken, { kind: 'clock_in' })
		]);
		expect(answers.map((answer) => answer.status).sort()).toEqual([200, 422]);
		expect((await invoke('attendance_add', sessionToken, { kind: 'clock_out' })).status).toBe(200);
	});

	test('a press taken back is announced to nobody but its owner', async () => {
		const originalFetch = globalThis.fetch;
		const backgroundWork: Promise<unknown>[] = [];
		const announcements: unknown[] = [];
		globalThis.fetch = createMockFetch(async (input, options) => {
			const url = new URL(input instanceof Request ? input.url : String(input));
			if (url.pathname === '/functions/v1/announce-attendance') {
				announcements.push(
					input instanceof Request ? await input.clone().json() : JSON.parse(String(options?.body))
				);
				return Response.json({ told: 0, reached: 0 });
			}
			return originalFetch(input, options);
		});
		try {
			const answered = await reach('/tools/attendance_add/invoke', sessionToken, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ input: { kind: 'clock_in' } })
			}, (work) => backgroundWork.push(work));
			expect(answered.status).toBe(200);
			expect(answered.body).toMatchObject({ result: { status: 'removed' } });
			await Promise.all(backgroundWork);
			expect(announcements).toEqual([{ what: 'clock', colleagues: false }]);
		} finally {
			await Promise.all(backgroundWork);
			globalThis.fetch = originalFetch;
		}
	});

	test('updating or deleting an attendance record refreshes the owner widget silently', async () => {
		const originalFetch = globalThis.fetch;
		const backgroundWork: Promise<unknown>[] = [];
		const announcements: unknown[] = [];
		globalThis.fetch = createMockFetch(async (input, options) => {
			const url = new URL(input instanceof Request ? input.url : String(input));
			if (url.pathname === '/functions/v1/announce-attendance') {
				announcements.push(
					input instanceof Request ? await input.clone().json() : JSON.parse(String(options?.body))
				);
				return Response.json({ told: 0, reached: 0 });
			}
			return originalFetch(input, options);
		});
		try {
			await moveAttendanceEarlier(client, memberID, 2);
			const added = await reach('/tools/attendance_add/invoke', sessionToken, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ input: { kind: 'clock_out' } })
			}, (work) => backgroundWork.push(work));
			expect(added.status).toBe(200);
			const event = savedAttendanceEventSchema.parse(
				Reflect.get(Reflect.get(Object(added.body), 'result'), 'event')
			);
			const earlier = new Date(Date.parse(event.occurredAt) - 60_000);
			const earlierTime = new Intl.DateTimeFormat('en-GB', {
				timeZone: 'Asia/Seoul',
				hour: '2-digit',
				minute: '2-digit',
				hourCycle: 'h23'
			}).format(earlier);
			await Promise.all(backgroundWork);
			backgroundWork.length = 0;
			announcements.length = 0;

			const updated = await reach('/tools/attendance_update/invoke', sessionToken, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ input: { corrections: [{ eventHint: event.id, time: earlierTime }], reason: '시간 수정' } })
			}, (work) => backgroundWork.push(work));
			expect(updated.status).toBe(200);
			await Promise.all(backgroundWork);
			backgroundWork.length = 0;
			expect(announcements).toEqual([{ what: 'clock', colleagues: false, refreshOnly: true }]);
			announcements.length = 0;

			const deleted = await reach('/tools/attendance_delete/invoke', sessionToken, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ input: { eventHint: event.id, reason: '오입력 삭제' } })
			}, (work) => backgroundWork.push(work));
			expect(deleted.status).toBe(200);
			await Promise.all(backgroundWork);
			expect(announcements).toEqual([{ what: 'clock', colleagues: false, refreshOnly: true }]);
		} finally {
			await Promise.all(backgroundWork);
			globalThis.fetch = originalFetch;
		}
	});
});

describe("a token whose owner has left", () => {
	test('is refused in the words the company machine refuses it with', async () => {
		const answered = await reach('/tools/person_list/invoke', departedToken, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ input: {} })
		});
		expect(answered.status).toBe(403);
		expect((answered.body as { message: string }).message).toBe('token owner is not active member');
	});

	test('still names them in the directory a colleague reads', async () => {
		const answered = await invoke('person_list', holdersToken, {});
		const people = z.array(z.object({ email: z.string(), employmentStatus: z.string() })).parse(resultOf(answered).people);
		expect(people).toContainEqual({ email: `${slug}-departed@example.test`, employmentStatus: 'departed' });
	});
});

describe('a tool a runtime beside the agent answers', () => {
	test('is refused rather than carried', async () => {
		const answered = await reach('/tools/browser_act/invoke', holdersToken, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ input: { commands: [['open', 'https://example.test/']] } })
		});

		expect(answered.status).toBe(400);
		expect((answered.body as { error: string }).error).toContain('browser_act');
	});
});

describe('the catalog', () => {
	test('is answered here, and a reading token sees fewer tools than a deleting one', async () => {
		const held = await reach('/tools', holdersToken);
		const read = await reach('/tools', readersToken);

		const heldTools = (held.body as { tools: unknown[] }).tools;
		const readTools = (read.body as { tools: unknown[] }).tools;
		expect(held.status).toBe(200);
		expect(heldTools.length > 0).toBe(true);
		expect(readTools.length < heldTools.length).toBe(true);
	});

	test('answers one tool by name, and refuses a name it does not carry', async () => {
		expect((await reach('/tools/task_list', holdersToken)).status).toBe(200);
		expect((await reach('/tools/no_such_tool', holdersToken)).status).toBe(404);
	});
});

describe('a scoped task board read', () => {
	test('enforces active membership and company RLS for actual board rows', async () => {
		const boardWeek = taskWeekOfDate(new Date()).startISO;
		const other = await provisionCompany(client,
			{ name: 'Other Board Fixture', slug: `${slug}-other-board`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
			`${slug}-other-board@example.test`);
		const ownID = crypto.randomUUID();
		const foreignID = crypto.randomUUID();
		try {
			const inserted = await client.from('task').insert([
				{ id: ownID, company_id: companyID, title: 'Owned board fixture', status: 'planned' },
				{ id: foreignID, company_id: other.companyID, title: 'Other company board fixture', status: 'planned' }
			]);
			if (inserted.error) throw new Error(inserted.error.message);
			const participants = await client.from('task_participant').insert([
				{ task_id: ownID, member_id: memberID }, { task_id: foreignID, member_id: other.adminMemberID }
			]);
			if (participants.error) throw new Error(participants.error.message);
			for (const token of [readersToken, administratorsToken]) {
				const answer = await invoke('task_board_get', token, { boardWeek, scope: 'all' });
				expect(answer.status).toBe(200);
				const { result } = z.object({ result: taskBoardResultSchema }).parse(answer.body);
				expect(result.tasks.some(task => task.taskID === ownID)).toBe(true);
				expect(result.tasks.some(task => task.taskID === foreignID)).toBe(false);
			}
			expect((await invoke('task_board_get', departedToken, { boardWeek })).status).toBe(403);
			expect((await invoke('task_board_get', null, { boardWeek })).status).toBe(401);
		} finally {
			await client.from('task').delete().eq('id', ownID);
			await client.from('company').delete().eq('id', other.companyID);
		}
	}, networkHookTimeout);

	test('a read token reaches the board without changing the legacy task list contract', async () => {
		const boardWeek = taskWeekOfDate(new Date()).startISO;
		const answered = await invoke('task_board_get', readersToken, { boardWeek });
		expect(answered.status).toBe(200);
		const body = z.object({ result: taskBoardResultSchema }).parse(answered.body);
		expect(body.result.boardWeek).toBe(boardWeek);
		expect(Array.isArray(body.result.childProgress)).toBe(true);
		expect((await invoke('task_list', readersToken, { boardWeek })).status).toBe(400);
	});

	test('requires a board week and never treats missing input as a complete history read', async () => {
		const answered = await invoke('task_board_get', readersToken, {});
		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('input.boardWeek');
	});
});

describe('a signed-in session', () => {
	test('reaches the same catalog its owner reaches, with no key issued', async () => {
		const answered = await reach('/tools', sessionToken);
		expect(answered.status).toBe(200);
		expect((answered.body as { tools: unknown[] }).tools.length > 0).toBe(true);
	});

	test('makes and revokes a token without holding one', async () => {
		const made = await mint(sessionToken, { name: 'from-a-session', permission: 'read' });
		expect(made.status).toBe(200);
		expect((made.body as { token: string }).token.startsWith('ik_')).toBe(true);
		expect((await revoke(sessionToken, 'from-a-session')).status).toBe(200);
	});
});

describe('the tokens a member holds', () => {
	test('are made, listed and revoked, and a token never outranks its maker', async () => {
		const made = (await mint(holdersToken, { name: 'made', permission: 'read' })).body as {
			name: string;
			permission: string;
			token: string;
		};
		expect(made.permission).toBe('read');

		const unnamed = (await mint(holdersToken, {})).body as { name: string };
		expect(unnamed.name).toBe('pat-1');

		const listed = (await tokens(holdersToken)).body as { tokens: { name: string }[] };
		const names = listed.tokens.map((token) => token.name);
		expect(names).toContain('made');
		expect(names).toContain('pat-1');

		expect((await mint(readersToken, { name: 'escalation', permission: 'delete' })).status).toBe(403);
		expect((await mint(holdersToken, { name: 'holder' })).status).toBe(409);

		expect((await revoke(holdersToken, 'holder')).status).toBe(409);
		expect((await revoke(holdersToken, 'never-existed')).status).toBe(404);
		expect((await revoke(holdersToken, made.name)).status).toBe(200);
		expect((await reach('/tools', made.token)).status).toBe(401);
	});
});

describe('a token that has lived its lifetime', () => {
	const dayMilliseconds = 24 * 60 * 60 * 1000;

	test('lives ninety days unless the maker asks for another whole number of days up to a year', async () => {
		const madeAt = Date.now();
		const made = (await mint(holdersToken, { name: 'ninety-days' })).body as { expiresAt: string };
		expect(Date.parse(made.expiresAt) - madeAt).toBeGreaterThanOrEqual(90 * dayMilliseconds - 60_000);
		expect(Date.parse(made.expiresAt) - madeAt).toBeLessThanOrEqual(90 * dayMilliseconds + 60_000);

		const week = (await mint(holdersToken, { name: 'a-week', expiresInDays: 7 })).body as { expiresAt: string };
		expect(Date.parse(week.expiresAt) - madeAt).toBeLessThanOrEqual(7 * dayMilliseconds + 60_000);

		expect((await mint(holdersToken, { name: 'none', expiresInDays: 0 })).status).toBe(400);
		expect((await mint(holdersToken, { name: 'forever', expiresInDays: 366 })).status).toBe(400);
		expect((await mint(holdersToken, { name: 'half', expiresInDays: 1.5 })).status).toBe(400);
	});

	test('is refused, and making one by the same name renews it', async () => {
		const longAgo = new Date(Date.now() - 2 * dayMilliseconds);
		const expired = await issuePersonalAccessToken(client, memberID, 'expired', 'read', 1, longAgo);

		const refused = await reach('/tools', expired);
		expect(refused.status).toBe(401);
		expect(messageOf(refused)).toBe('this token has expired; make another by the same name to renew it');

		const renewed = (await mint(holdersToken, { name: 'expired', permission: 'read' })).body as { token: string };
		expect((await reach('/tools', renewed.token)).status).toBe(200);
	});

	test('is listed with when it expires and when it was last used', async () => {
		const used = await issuePersonalAccessToken(client, memberID, 'used', 'read');
		expect((await reach('/tools', used)).status).toBe(200);

		const listed = (await tokens(holdersToken)).body as {
			tokens: { name: string; expiresAt: string; lastUsedAt: string | null }[];
		};
		const entry = listed.tokens.find((token) => token.name === 'used');
		expect(Date.parse(entry?.expiresAt ?? '')).toBeGreaterThan(Date.now());
		expect(Date.parse(entry?.lastUsedAt ?? '')).toBeGreaterThan(Date.now() - 60_000);
	});
});

describe('a tool whose rows live in the record', () => {
	test('answers every call one token makes at once, the way a home screen widget reads what it shows', async () => {
		const email = `${slug}-widget@example.test`;
		const widgetMemberID = await addMember(client, companyID, email);
		const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
		await client.from('member').update({ user_id: account.user!.id, status: 'active' }).eq('id', widgetMemberID);
		const widgetToken = await issuePersonalAccessToken(client, widgetMemberID, 'ios-widget', 'write');

		const answered = await Promise.all([
			invoke('attendance_list', widgetToken, {}),
			invoke('company_settings_get', widgetToken, {})
		]);
		expect(answered.map((answer) => [answer.status, messageOf(answer)])).toEqual([
			[200, ''],
			[200, '']
		]);
	});

	test('is answered here, without a gateway to any company machine', async () => {
		const answered = await reach('/tools/person_list/invoke', holdersToken, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ input: {} })
		});
		expect(answered.status).toBe(200);
		expect((answered.body as { tool: string }).tool).toBe('person_list');
	});

	// The route reads a blank as a field left out wherever the field refuses one,
	// so a clearing this side of it has to survive that read to reach the record.
	test('takes a task out from under its parent, which is a blank the route must not swallow', async () => {
		const parent = await invoke('task_add', holdersToken, { title: '경로를 지나는 상위 업무' });
		const child = await invoke('task_add', holdersToken, {
			title: '경로를 지나는 하위 업무',
			parentTaskHint: resultOf(parent).taskID as string
		});
		expect(resultOf(child).parentTaskID).toBe(resultOf(parent).taskID as string);

		const released = await invoke('task_update', holdersToken, {
			taskHint: resultOf(child).taskID as string,
			parentTaskHint: ''
		});
		expect(released.status).toBe(200);
		expect(resultOf(released).parentTaskID).toBe('');
	});

	test('is reachable even when the model is never shown it, which is how the board writes labels', async () => {
		const answered = await invoke('task_vocabulary_set', administratorsToken, {
			businesses: [{ name: '사업하나', color: '#2563eb' }],
			types: [{ name: '개선' }]
		});
		expect(answered.status).toBe(200);
		expect((resultOf(answered).businesses as { name: string }[]).map((label) => label.name)).toEqual(['사업하나']);
	});

	test("records the requester's own consent once, and leaves every colleague's alone", async () => {
		const before = await invoke('person_consent_get', sessionToken, {});
		expect(before.status).toBe(200);
		expect(resultOf(before)).toEqual({ hasConsented: false, consentedAt: '' });

		const added = await invoke('person_consent_add', sessionToken, {});
		expect(added.status).toBe(200);
		expect(resultOf(added).hasConsented).toBe(true);
		const consentedAt = String(resultOf(added).consentedAt);
		expect(Number.isNaN(Date.parse(consentedAt))).toBe(false);

		const addedAgain = await invoke('person_consent_add', sessionToken, {});
		expect(resultOf(addedAgain).consentedAt).toBe(consentedAt);

		const administrators = await invoke('person_consent_get', administratorsToken, {});
		expect(resultOf(administrators)).toEqual({ hasConsented: false, consentedAt: '' });
	});

	test('deletes only the requester\'s own account, keeps them on the record as departed without their address or picture, and refuses the last administrator', async () => {
		const leaver = await memberWhoMayLeave('leaver');
		const leaverID = leaver.memberID;
		const leaverAccountID = leaver.accountID;
		const leaversSession = await sessionOf(leaverID);
		const picturePath = `${companyID}/file/${crypto.randomUUID()}`;
		const uploaded = await client.storage.from('asset').upload(picturePath, new Blob(['picture'], { type: 'image/png' }));
		expect(uploaded.error).toBeNull();
		const kept = await client.from('file').insert({ path: picturePath, digest: 'a'.repeat(64) });
		expect(kept.error).toBeNull();
		const pictured = await client.from('member').update({ profile_image: picturePath }).eq('id', leaverID);
		expect(pictured.error).toBeNull();

		const deleted = await invoke('person_account_delete', leaversSession, {});
		expect(deleted.status).toBe(200);
		expect(resultOf(deleted)).toEqual({ personID: leaverID });

		const { data: departed } = await client.from('member').select('status, email, profile_image, phone_number, user_id').eq('id', leaverID).single();
		expect(departed).toEqual({ status: 'departed', email: `withdrawn-${leaverID}@member.invalid`, profile_image: null, phone_number: null, user_id: null });
		const { data: picture } = await client.from('file').select('is_only_copy, file_reader(path)').eq('path', picturePath).single();
		expect(picture).toEqual({ is_only_copy: false, file_reader: [] });
		const account = await client.auth.admin.getUserById(leaverAccountID);
		expect(account.data.user).toBeNull();

		const administrators = await invoke('person_account_delete', administratorsSession, {});
		expect(administrators.status).toBe(400);
		expect((administrators.body as { errorCode: string }).errorCode).toBe('person_is_last_administrator');
	});

	test('is refused by rung before it runs', async () => {
		const answered = await reach('/tools/task_delete/invoke', readersToken, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ input: { taskHint: 'anything' } })
		});
		expect(answered.status).toBe(403);
	});
});

describe('a task write tells the people it reaches', () => {
	async function announcementsOf(write: () => Promise<RouteAnswer>): Promise<{ answered: RouteAnswer; told: unknown[] }> {
		const originalFetch = globalThis.fetch;
		const told: unknown[] = [];
		globalThis.fetch = createMockFetch(async (input, options) => {
			const url = new URL(input instanceof Request ? input.url : String(input));
			if (url.pathname === '/functions/v1/announce-task') {
				told.push(input instanceof Request ? await input.clone().json() : JSON.parse(String(options?.body)));
				return Response.json({ told: 0, reached: 0 });
			}
			return originalFetch(input, options);
		});
		try {
			return { answered: await write(), told };
		} finally {
			globalThis.fetch = originalFetch;
		}
	}

	async function administratorID(): Promise<string> {
		const { data, error } = await client
			.from('member')
			.select('id')
			.eq('company_id', companyID)
			.eq('email', `${slug}-admin@example.test`)
			.single<{ id: string }>();
		if (error) throw new Error(error.message);
		return data.id;
	}

	test('a task added for someone else asks them, and moves nothing', async () => {
		const asked = await administratorID();
		const { answered, told } = await announcementsOf(() =>
			invoke('task_add', holdersToken, {
				title: '알림을 거치는 요청 업무',
				participantPersonHints: [`${slug}-admin@example.test`]
			})
		);
		expect(answered.status).toBe(200);
		expect(told).toEqual([{ taskID: resultOf(answered).taskID, moved: false, askedMemberIDs: [asked] }]);
	});

	test('a task the writer keeps for themselves tells nobody', async () => {
		const { answered, told } = await announcementsOf(() => invoke('task_add', holdersToken, { title: '혼자 하는 업무' }));
		expect(answered.status).toBe(200);
		expect(told).toEqual([]);
	});

	test('a status change is a move, and a title change is not', async () => {
		const added = await invoke('task_add', holdersToken, { title: '옮겨지는 업무', status: 'planned' });
		const taskID = resultOf(added).taskID as string;

		const renamed = await announcementsOf(() => invoke('task_update', holdersToken, { taskHint: taskID, title: '이름만 바뀐 업무' }));
		expect(renamed.answered.status).toBe(200);
		expect(renamed.told).toEqual([]);

		const moved = await announcementsOf(() => invoke('task_update', holdersToken, { taskHint: taskID, status: 'in_progress' }));
		expect(moved.answered.status).toBe(200);
		expect(moved.told).toEqual([{ taskID, moved: true, askedMemberIDs: [] }]);
	});

	test('someone added to a task already standing is asked', async () => {
		const asked = await administratorID();
		const added = await invoke('task_add', holdersToken, { title: '나중에 함께하는 업무' });
		const taskID = resultOf(added).taskID as string;

		const { answered, told } = await announcementsOf(() =>
			invoke('task_update', holdersToken, {
				taskHint: taskID,
				participantPersonHints: [`${slug}-holder@example.test`, `${slug}-admin@example.test`]
			})
		);
		expect(answered.status).toBe(200);
		expect(told).toEqual([{ taskID, moved: false, askedMemberIDs: [asked] }]);
	});
});

describe('a tool the company machine runs', () => {
	test('is refused with no gateway configured rather than answered here', async () => {
		const answered = await invoke('message_send', holdersToken, {
			targetType: 'channel',
			channelName: 'town-square',
			message: 'hello'
		});
		expect(answered.status).toBe(503);
	});

	test('is refused here when its input does not fit, before anything is carried', async () => {
		const answered = await invoke('message_send', holdersToken, {
			targetType: 'channel',
			conversationID: 'c1',
			message: 'hello'
		});
		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('input.conversationID');
	});
});

describe('what the agent did and remembers', () => {
	const run = { taskRunID: 'run-1' };

	test('is read through the company machine by any token', async () => {
		for (const [name, input] of [['host_run_list', { status: 'waiting_approval' }], ['host_run_get', run], ['memory_fact_list', { scopeType: 'person' }], ['persona_skill_list', {}], ['persona_learned_skill_get', { id: 'skill-1' }]] as const) {
			expect([name, (await invoke(name, readersToken, input)).status]).toEqual([name, 503]);
		}
	});

	test('is changed only by a token whose permission reaches the change', async () => {
		const writersToken = await issuePersonalAccessToken(client, memberID, 'writer', 'write');
		for (const [name, input] of [['host_run_retry', run], ['host_run_approve', { ...run, holdID: 'hold-1', decision: 'reject' }]] as const) {
			expect([name, (await invoke(name, readersToken, input)).status]).toEqual([name, 403]);
			expect([name, (await invoke(name, writersToken, input)).status]).toEqual([name, 503]);
		}
		for (const [name, input] of [['host_run_delete', run], ['memory_fact_delete', { factIDs: ['fact-1'] }], ['schedule_delete', { scheduleHints: ['schedule-1'] }]] as const) {
			expect([name, (await invoke(name, writersToken, input)).status]).toEqual([name, 403]);
			expect([name, (await invoke(name, holdersToken, input)).status]).toEqual([name, 503]);
		}
	});
});

describe('a channel changed in the messenger', () => {
	test('is carried to the company machine as the requester, never answered here', async () => {
		const answered = await invoke('channel_member_delete', holdersToken, {
			channelHint: 'launch',
			personHint: 'colleague@example.com'
		});
		expect(answered.status).toBe(503);
	});

	test('is refused a channel hint left out, before anything is carried', async () => {
		const answered = await invoke('channel_member_add', holdersToken, { personHints: ['colleague@example.com'] });
		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('channelHint');
	});

	test('is refused deletion by a token that may only read', async () => {
		const answered = await invoke('channel_delete', readersToken, { channelHint: 'launch' });
		expect(answered.status).toBe(403);
	});

	test('is carried to the company machine when it is archived or restored', async () => {
		const archived = await invoke('channel_archive', holdersToken, { channelHint: 'launch' });
		const restored = await invoke('channel_restore', holdersToken, { channelHint: 'launch' });
		expect([archived.status, restored.status]).toEqual([503, 503]);
	});

	test('is refused archiving by a token that may only read', async () => {
		const answered = await invoke('channel_archive', readersToken, { channelHint: 'launch' });
		expect(answered.status).toBe(403);
	});
});

describe('the channels a requester can see', () => {
	test('are read on the company machine, even by a token that may only read', async () => {
		const answered = await invoke('channel_list', readersToken, { limit: 50 });
		expect(answered.status).toBe(503);
	});

	test('are refused a page larger than a hundred, before anything is carried', async () => {
		const answered = await invoke('channel_list', holdersToken, { limit: 101 });
		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('limit');
	});
});

describe('what a requester has not read yet', () => {
	test('is read on the company machine, even by a token that may only read', async () => {
		const inbox = await invoke('message_inbox_list', readersToken, { unreadOnly: true });
		const channel = await invoke('channel_get', readersToken, { channelHint: 'launch' });
		const emoji = await invoke('message_emoji_list', readersToken, {});
		const thread = await invoke('message_search', readersToken, { threadMessageID: 'event-1' });
		expect([inbox.status, channel.status, emoji.status, thread.status]).toEqual([503, 503, 503, 503]);
	});

	test('is marked read by a token that may write and refused to one that may only read', async () => {
		const marked = await invoke('conversation_mark', holdersToken, { channelName: 'launch' });
		const refused = await invoke('conversation_mark', readersToken, { channelName: 'launch' });
		expect([marked.status, refused.status]).toEqual([503, 403]);
	});

	test('is not marked for two things at once or for none, before anything is carried', async () => {
		const two = await invoke('conversation_mark', holdersToken, { channelName: 'launch', messageID: 'event-1' });
		const none = await invoke('conversation_mark', holdersToken, {});
		expect([two.status, none.status]).toEqual([400, 400]);
	});
});

describe('the conversations a requester can send to', () => {
	test('are read on the company machine, even by a token that may only read', async () => {
		const answered = await invoke('conversation_list', readersToken, { limit: 30 });
		expect(answered.status).toBe(503);
	});

	test('are refused a page larger than a hundred, before anything is carried', async () => {
		const answered = await invoke('conversation_list', holdersToken, { limit: 101 });
		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('limit');
	});
});

type PictureAnswer = { status: number; location: string };

async function pictureAs(token: string | null, personID: string): Promise<PictureAnswer> {
	const request = asking(`/people/${personID}/picture`, token);
	try {
		const response = await readPersonPicture({ request, url: new URL(request.url),
			params: { personID }, platform: undefined } as Parameters<typeof readPersonPicture>[0]);
		return { status: response.status, location: response.headers.get('Location') ?? '' };
	} catch (thrown) {
		const refusal = thrown as { status?: number };
		if (typeof refusal.status !== 'number') throw thrown;
		return { status: refusal.status, location: '' };
	}
}

async function pictureKeptFor(pictureCompanyID: string, pictureMemberID: string): Promise<string> {
	const picturePath = `${pictureCompanyID}/file/${crypto.randomUUID()}`;
	const uploaded = await client.storage.from('asset').upload(picturePath, new Blob(['picture'], { type: 'image/png' }));
	if (uploaded.error) throw new Error(uploaded.error.message);
	const kept = await client.from('file').insert({ path: picturePath, digest: crypto.randomUUID().replaceAll('-', '').repeat(2) });
	if (kept.error) throw new Error(kept.error.message);
	const pictured = await client.from('member').update({ profile_image: picturePath }).eq('id', pictureMemberID);
	if (pictured.error) throw new Error(pictured.error.message);
	return picturePath;
}

async function pictureForgotten(pictureMemberID: string, picturePath: string): Promise<void> {
	await client.from('member').update({ profile_image: null }).eq('id', pictureMemberID);
	await client.storage.from('asset').remove([picturePath]);
	await client.from('file').delete().eq('path', picturePath);
}

async function colleaguePictureAnswer(token: string): Promise<RouteAnswer> {
	const picturePath = await pictureKeptFor(companyID, adminMemberID);
	try {
		const { status } = await pictureAs(token, adminMemberID);
		return { status, body: null };
	} finally {
		await pictureForgotten(adminMemberID, picturePath);
	}
}

describe('a colleague\'s picture', () => {
	test('redirects a token that may only read to a short-lived address of the picture', async () => {
		const picturePath = await pictureKeptFor(companyID, adminMemberID);
		try {
			const answered = await pictureAs(readersToken, adminMemberID);
			expect(answered.status).toBe(302);
			expect(answered.location).toContain(`/storage/v1/object/sign/asset/${picturePath}?token=`);
		} finally {
			await pictureForgotten(adminMemberID, picturePath);
		}
	});

	test('is not found for a colleague without one, or a person of another company, alike', async () => {
		const other = await provisionCompany(client,
			{ name: 'Other Picture Fixture', slug: `${slug}-other-picture`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
			`${slug}-other-picture@example.test`);
		try {
			const picturePath = await pictureKeptFor(other.companyID, other.adminMemberID);
			const withoutOne = await pictureAs(holdersToken, memberID);
			const ofAnotherCompany = await pictureAs(holdersToken, other.adminMemberID);
			await pictureForgotten(other.adminMemberID, picturePath);

			expect(withoutOne).toEqual({ status: 404, location: '' });
			expect(ofAnotherCompany).toEqual(withoutOne);
			expect((await pictureAs(holdersToken, 'not-an-id')).status).toBe(404);
		} finally {
			await client.from('company').delete().eq('id', other.companyID);
		}
	});

	test('is refused without a token', async () => {
		expect((await pictureAs(null, adminMemberID)).status).toBe(401);
	});
});

describe('a reaction, a hidden conversation and a rewritten message', () => {
	test('are carried to the company machine, never answered here', async () => {
		for (const [name, input] of [
			['message_reaction_add', { messageID: 'a-message', emoji: '+1' }],
			['conversation_hide', { personHint: 'colleague@example.com' }],
			['message_update', { messageID: 'a-message', text: 'the whole new text' }],
			['message_question_answer', { messageID: 'a-message', optionHint: 'approve' }]
		] as const) {
			const answered = await invoke(name, holdersToken, input);
			expect(answered.status).toBe(503);
		}
	});

	test('are answered to a reading token only where they read', async () => {
		expect((await invoke('message_attachment_download', readersToken, { messageID: 'a-message' })).status).toBe(503);
		expect((await invoke('message_question_answer', readersToken, { messageID: 'a-message', optionHint: 'approve' })).status).toBe(403);
		expect((await invoke('channel_delete', readersToken, { channelHint: 'a-channel' })).status).toBe(403);
	});

	test('refuses a rewrite that also quotes a span, before anything is carried', async () => {
		const answered = await invoke('message_update', holdersToken, {
			messageID: 'a-message',
			text: 'the whole new text',
			oldText: 'old',
			newText: 'new'
		});
		expect(answered.status).toBe(400);
	});
});

describe('looking at what a destructive call would touch', () => {
	test('answers no target for a tool that has nothing to look at', async () => {
		const answered = await preview('task_list', holdersToken, {});
		expect(answered.status).toBe(200);
		expect(answered.body).toEqual({ tool: 'task_list', target: null });
	});

	test('answers no target for a tool the company machine answers', async () => {
		const answered = await preview('message_delete', holdersToken, { messageIDs: ['a-message'] });
		expect(answered.status).toBe(200);
		expect(answered.body).toEqual({ tool: 'message_delete', target: null });
	});

	test('is refused by rung before it resolves anything', async () => {
		const answered = await preview('task_delete', readersToken, { taskHint: 'anything' });
		expect(answered.status).toBe(403);
	});

	test('reads the input against the same schema the call is held to', async () => {
		const answered = await preview('task_delete', holdersToken, { colour: 'red' });
		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('input.colour');
	});
});

describe('input the catalog does not publish', () => {
	test('is refused for a value outside the enum, naming the field', async () => {
		const answered = await invoke('task_add', holdersToken, { title: 'a task', size: 'huge' });
		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('input.size');
	});

	test('is refused for a field the strict object does not carry', async () => {
		const answered = await invoke('task_list', holdersToken, { colour: 'red' });
		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('input.colour');
	});

	test('is refused for a required field left out', async () => {
		const answered = await invoke('task_add', holdersToken, { size: 'M' });
		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('input.title');
	});

	test('lets an input the catalog does publish through to the record', async () => {
		const answered = await invoke('task_list', holdersToken, { scope: 'self' });
		expect(answered.status).toBe(200);
	});

	test('answers the labels a company registered in the colours it gave them', async () => {
		await client
			.from('company')
			.update({ task_vocabulary: { businesses: [{ name: '영업', color: '#2563eb' }], types: [] } })
			.eq('id', companyID);

		const answered = await invoke('task_list', holdersToken, { scope: 'self' });
		const labels = (answered.body as { result: { registeredLabels: { businesses: unknown[] } } }).result
			.registeredLabels;

		expect(labels.businesses).toEqual([{ name: '영업', color: '#2563eb' }]);
	});
});

function resultOf(answered: RouteAnswer): Record<string, unknown> {
	return (answered.body as { result: Record<string, unknown> }).result;
}

function descriptorOf(answered: RouteAnswer): Record<string, unknown> {
	return answered.body as Record<string, unknown>;
}

describe('the CRM this company keeps', () => {
	test('is opened through the route: the words it runs in, an organization, a person and a deal', async () => {
		const words = await invoke('crm_vocabulary_set', administratorsToken, {
			organizationTypes: [{ id: 'customer', name: '고객' }],
			pipelines: [{ id: 'partnership', name: '파트너십' }]
		});
		expect(words.status).toBe(200);

		const organization = await invoke('crm_organization_add', holdersToken, {
			name: '샘플상사',
			types: ['customer'],
			importance: 'high'
		});
		expect(organization.status).toBe(200);
		expect(resultOf(organization).name).toBe('샘플상사');

		const contact = await invoke('crm_contact_add', holdersToken, {
			organizationHint: '샘플상사',
			name: '박예시',
			email: 'yesi@example.com'
		});
		expect(contact.status).toBe(200);

		const deal = await invoke('crm_opportunity_add', holdersToken, {
			organizationHint: '샘플상사',
			title: '샘플상사 도입',
			contactHint: 'yesi',
			amount: { amount: 18000000, currency: 'KRW' }
		});
		expect(deal.status).toBe(200);
		expect(resultOf(deal).stage).toBe('waiting');
		expect(resultOf(deal).pipeline).toBe('partnership');
	});

	test('is read by a signed-in session and by a token alike', async () => {
		const throughASession = await invoke('crm_organization_list', sessionToken, { query: '샘플상사' });
		const throughAToken = await invoke('crm_opportunity_list', holdersToken, { stage: 'waiting' });

		expect((resultOf(throughASession).organizations as unknown[]).length).toBe(1);
		expect((resultOf(throughAToken).opportunities as unknown[]).length).toBe(1);
		expect((resultOf(await invoke('crm_contact_list', sessionToken, {})).contacts as unknown[]).length).toBe(1);
	});

	test('changes a deal, then moves it, and the closing move settles what it was worth', async () => {
		const changed = await invoke('crm_opportunity_update', holdersToken, {
			opportunityHint: '샘플상사 도입',
			amount: { amount: 20000000, currency: 'KRW' },
			expectedCloseDate: '2026-09-30'
		});
		expect(changed.status).toBe(200);
		expect(resultOf(changed).amount).toEqual({ amount: 20000000, currency: 'KRW' });
		expect(resultOf(changed).expectedCloseTimeZone).toBe('Asia/Seoul');

		const moved = await invoke('crm_opportunity_move', holdersToken, {
			opportunityHint: '샘플상사 도입',
			stage: 'review',
			position: 1
		});
		expect(resultOf(moved).stage).toBe('review');

		const closed = await invoke('crm_opportunity_move', holdersToken, {
			opportunityHint: '샘플상사 도입',
			stage: 'done'
		});
		expect(resultOf(closed).stage).toBe('done');
		expect(resultOf(closed).settledAmount).toEqual({ amount: 20000000, currency: 'KRW' });
	});

	test('pauses only the archive, which no call brings back', async () => {
		const move = await reach('/tools/crm_opportunity_move', holdersToken);
		const update = await reach('/tools/crm_opportunity_update', holdersToken);
		const archive = await reach('/tools/crm_opportunity_archive', holdersToken);

		expect(descriptorOf(move).requiresApproval).toBeUndefined();
		expect(descriptorOf(archive).requiresApproval).toBe(true);
		expect(descriptorOf(update).requiresApproval).toBeUndefined();
		expect(descriptorOf(archive).sideEffectClass).toBe('destructive');
	});

	test('refuses a stage the record does not name, before anything is carried', async () => {
		const answered = await invoke('crm_opportunity_move', holdersToken, {
			opportunityHint: '샘플상사 도입',
			stage: 'negotiating'
		});

		expect(answered.status).toBe(400);
		expect(messageOf(answered)).toContain('input.stage');
	});

	test('refuses a hint that names nothing, with the candidates to name instead', async () => {
		const answered = await invoke('crm_organization_update', holdersToken, {
			organizationHint: '없는회사',
			importance: 'low'
		});

		expect(answered.status).toBe(409);
		expect((answered.body as { errorCode: string }).errorCode).toBe('crm_organization_not_found');
	});

	test('refuses a token that may only read, and one whose owner has left', async () => {
		const readOnly = await invoke('crm_organization_add', readersToken, { name: '읽기만' });
		expect(readOnly.status).toBe(403);

		const departed = await invoke('crm_organization_list', departedToken, {});
		expect(departed.status).toBe(403);
		expect(messageOf(departed)).toBe('token owner is not active member');
	});

	test('records an activity and lists it back against the deal', async () => {
		const recorded = await invoke('crm_activity_save', holdersToken, {
			organizationHint: '샘플상사',
			opportunityHint: '샘플상사 도입',
			title: '킥오프 미팅',
			kind: 'meeting',
			note: '요구사항을 들었다',
			startsAt: '2026-09-02T09:00:00+09:00'
		});
		expect(recorded.status).toBe(200);
		expect(resultOf(recorded).content).toBe('요구사항을 들었다');

		const listed = await invoke('crm_activity_list', holdersToken, { opportunityHint: '샘플상사 도입' });
		const kept = resultOf(listed).activities as { title: string; kind: string }[];
		expect(kept.map((activity) => activity.title)).toContain('킥오프 미팅');
		expect(kept.map((activity) => activity.kind)).toContain('stage_change');
	});

	test('says what an archive would take away, then takes it away', async () => {
		const target = await preview('crm_opportunity_archive', holdersToken, {
			opportunityHint: '샘플상사 도입'
		});
		expect(target.status).toBe(200);
		expect((target.body as { target: { title: string } }).target.title).toBe('샘플상사 도입');

		const archived = await invoke('crm_opportunity_archive', holdersToken, {
			opportunityHint: '샘플상사 도입'
		});
		expect(archived.status).toBe(200);

		const left = await invoke('crm_opportunity_list', holdersToken, {});
		expect((resultOf(left).opportunities as unknown[]).length).toBe(0);
		expect(
			(resultOf(await invoke('crm_opportunity_list', holdersToken, { includeArchived: true }))
				.opportunities as unknown[]).length
		).toBe(1);
	});
});

async function uploadedBy(uploaderID: string, picture: File): Promise<string> {
	const storagePath = `${companyID}/person/${uploaderID}/upload/${crypto.randomUUID()}`;
	const { error } = await client.storage.from('asset').upload(storagePath, picture, { contentType: picture.type });
	if (error) throw new Error(error.message);
	return storagePath;
}

function memberPictureCall(token: string, body: Record<string, unknown>): Promise<RouteAnswer> {
	return reach('/member/profile-image', token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

describe("a member's own picture", () => {
	const drawn = () => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], 'drawn.png', { type: 'image/png' });
	const messenger = () => new File([new Uint8Array([255, 216, 255, 224, 2])], 'messenger.jpg', { type: 'image/jpeg' });
	const kept = async (picture: File) => memberPictureCall(holdersToken, { storagePath: await uploadedBy(memberID, picture) });

	test('is refused to a token that may only read', async () => {
		expect((await memberPictureCall(readersToken, { storagePath: await uploadedBy(memberID, drawn()) })).status).toBe(403);
	});

	test('is refused when nothing was uploaded, when somebody else uploaded it, and when it is not a picture', async () => {
		expect((await memberPictureCall(holdersToken, {})).status).toBe(400);
		expect((await memberPictureCall(holdersToken, { storagePath: `${companyID}/person/${memberID}/upload/nothing` })).status).toBe(409);
		expect((await memberPictureCall(holdersToken, { storagePath: await uploadedBy(adminMemberID, drawn()) })).status).toBe(400);
		expect((await kept(new File([new Uint8Array([37, 80, 68, 70])], 'terms.pdf', { type: 'application/pdf' }))).status).toBe(400);
	});

	test('is kept, left alone when the same picture comes again, and replaced by the messenger picture', async () => {
		expect((await kept(drawn())).body).toEqual({ kept: true });
		expect((await kept(drawn())).body).toEqual({ kept: false });
		expect((await kept(messenger())).body).toEqual({ kept: true });
	});

	test('taken with a phone is left alone when it comes again, and neither upload stays behind', async () => {
		const photo = () => new File([sidewaysPhonePhoto()], 'photo.jpg', { type: 'image/jpeg' });
		const uploads = [await uploadedBy(memberID, photo()), await uploadedBy(memberID, photo())];

		expect((await memberPictureCall(holdersToken, { storagePath: uploads[0] })).body).toEqual({ kept: true });
		expect((await memberPictureCall(holdersToken, { storagePath: uploads[1] })).body).toEqual({ kept: false });
		for (const upload of uploads) expect((await client.storage.from('asset').info(upload)).data).toBeNull();
	});

	test('is read by a colleague, and the one it replaced by nobody', async () => {
		const shown = async () => (await client.from('member').select('profile_image').eq('id', memberID).single<{ profile_image: string }>()).data?.profile_image ?? '';
		const replaced = await shown();
		await kept(drawn());
		const colleague = asMember({ projectURL, publishableKey }, administratorSession).storage.from('asset');

		expect((await colleague.createSignedUrl(await shown(), 60)).error).toBeNull();
		expect((await colleague.createSignedUrl(replaced, 60)).error).not.toBeNull();
	});
});

type Operation = { path: string; method: string };
type PathsOfDocument = Record<string, Record<string, unknown> | undefined>;

function documentedOperations(): Operation[] {
	const paths = (createOpenApiDocument('en') as { paths: PathsOfDocument }).paths;
	const operations: Operation[] = [];
	for (const [path, methods] of Object.entries(paths)) {
		for (const method of Object.keys(methods ?? {})) operations.push({ path, method });
	}
	return operations;
}

// A documented path carries {name} where a real call carries a tool. The routes
// only have to recognise the shape, so any name they can resolve will do.
type MemberWhoMayLeave = { memberID: string; email: string; accountID: string; token: string };

async function sessionOf(memberID: string): Promise<string> {
	return (await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID)).accessToken;
}

async function memberWhoMayLeave(name: string): Promise<MemberWhoMayLeave> {
	const email = `${slug}-${name}@example.test`;
	const memberID = await addMember(client, companyID, email);
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	const accountID = account.user!.id;
	await client.from('member').update({ user_id: accountID, status: 'active', phone_number: '000-0000-0000' }).eq('id', memberID);
	const token = await issuePersonalAccessToken(client, memberID, name, 'delete');
	return { memberID, email, accountID, token };
}

function reachDocumented(operation: Operation, revocableName: string): Promise<RouteAnswer> {
	const method = operation.method.toUpperCase();
	const carriesBody = method === 'POST' || method === 'PUT' || method === 'PATCH';
	const path = operation.path.replace('{name}', 'task_list').replace('{view}', 'runs');
	if (path === '/mcp') return speakMCP(holdersToken);
	if (path === '/mcp/read-only') return speakMCP(holdersToken, reachReadOnlyMCP);
	if (path === '/tokens') return tokens(holdersToken);
	if (operation.path === '/data-room/links/{linkID}') {
		const linkID = dataRoomLinkID;
		const request = asking(`/data-room/links/${linkID}`, sessionToken, { method });
		const route = method === 'POST' ? unlockDataRoomLink : readDataRoomLink;
		return answerOf(() => Promise.resolve(route({ request, url: new URL(request.url),
			params: { linkID }, platform: undefined, cookies: { get: () => dataRoomLinkCookie, set: () => {} }, getClientAddress: () => '127.0.0.1' })));
	}
	if (path === '/data-room/{companyID}/website-preview') return websitePreviewAs(sessionToken);
	if (path === '/data-room/{companyID}') {
		const request = asking(`/data-room/${companyID}`, sessionToken);
		return answerOf(() => Promise.resolve(readDataRoom({ request, url: new URL(request.url),
			params: { companyID }, platform: undefined } as Parameters<typeof readDataRoom>[0])));
	}
	if (operation.path === '/data-room/preview/{circleID}') return previewAs(administratorSession, 'investor');
	if (operation.path === '/data-room/company') return companyAs(sessionToken);
	if (operation.path === '/data-room/public/{slug}') {
		const request = asking(`/data-room/public/${slug}`, null);
		return answerOf(() => Promise.resolve(findPublicDataRoom({ request, url: new URL(request.url),
			params: { slug }, platform: undefined } as Parameters<typeof findPublicDataRoom>[0])));
	}
	if (operation.path === '/tasks/invitations/{invitationID}') return acceptTaskInvitationAs(sessionToken, crypto.randomUUID());
	if (operation.path === '/tasks/shared/{companyID}') return sharedTasksAs(sessionToken);
	if (operation.path === '/people/{personID}/picture') return colleaguePictureAnswer(holdersToken);
	const modelGatewayRoute = modelGatewayRoutes[path];
	if (modelGatewayRoute) {
		const request = asking(path, holdersToken, { method, ...(carriesBody ? { body: '{}' } : {}) });
		return answerOf(() => modelGatewayRoute({ request, platform: undefined }));
	}
	if (operation.path === '/emails') return emailCall(sendEmail, '/emails', {});
	if (operation.path === '/emails/batch') return emailCall(sendEmailBatch, '/emails/batch', []);
	if (operation.path === '/emails/{id}') return readASentEmail();
	if (path === '/token' && method === 'POST') return mint(holdersToken, {});
	if (path === '/token' && method === 'DELETE') return revoke(holdersToken, revocableName);
	if (path === '/tools/person_account_delete/invoke') {
		return memberWhoMayLeave(revocableName).then(async (leaver) => reach(path, await sessionOf(leaver.memberID), {
			method, headers: { 'Content-Type': 'application/json' }, body: '{}'
		}));
	}
	return reach(path, holdersToken, {
		method,
		headers: { 'Content-Type': 'application/json' },
		...(carriesBody ? { body: '{}' } : {})
	});
}

type EmailRoute = (event: never) => Response | Promise<Response>;

function emailCall(route: EmailRoute, path: string, body: unknown): Promise<RouteAnswer> {
	const request = asking(path, holdersToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	return answerOf(() => Promise.resolve(route({ request, url: new URL(request.url), params: {}, platform: undefined } as never)));
}

async function readASentEmail(): Promise<RouteAnswer> {
	const recorded = await client.from('sent_email')
		.insert({ member_id: memberID, message_id: '<documented@example.test>', sender: 'holder@example.test', to_addresses: ['reader@example.test'], subject: 'Documented' })
		.select('id').single();
	if (recorded.error) throw new Error(recorded.error.message);
	const id = z.string().uuid().parse(recorded.data.id);
	const request = asking(`/emails/${id}`, holdersToken);
	return answerOf(() => Promise.resolve(readEmail({ request, url: new URL(request.url), params: { id }, platform: undefined } as unknown as Parameters<typeof readEmail>[0])));
}

function speakMCP(token: string, reach = reachMCP): Promise<RouteAnswer> {
	const request = asking('/mcp', token, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
		body: JSON.stringify({
			jsonrpc: '2.0',
			id: 1,
			method: 'initialize',
			params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'conformance', version: '1' } }
		})
	});
	return answerOf(() =>
		Promise.resolve(
			reach({
				request,
				url: new URL(request.url),
				params: {},
				platform: undefined
			} as unknown as Parameters<typeof reachMCP>[0])
		)
	);
}

describe('the documented endpoints', () => {
	test('are more than a handful, so an empty document cannot pass this', () => {
		expect(documentedOperations().length > 30).toBe(true);
	});

	test('are all reachable, and none answers as if it carried no token', async () => {
		const wrong: string[] = [];
		for (const [ordinal, operation] of documentedOperations().entries()) {
			// Only the revoking operation spends a token, so only it needs one minted.
			const revocableName = `conformance-${ordinal}`;
			if (operation.path === '/token' && operation.method.toUpperCase() === 'DELETE') {
				await mint(holdersToken, { name: revocableName, permission: 'read' });
			}
			const answered = await reachDocumented(operation, revocableName);
			if ([401, 404, 405].includes(answered.status)) {
				wrong.push(`${operation.method.toUpperCase()} ${operation.path} -> ${answered.status}`);
			}
		}
		expect(wrong).toEqual([]);
	}, 60_000);

	test('cover every path these routes answer', () => {
		const documented = new Set(
			documentedOperations().map((operation) => `${operation.method} ${operation.path}`)
		);
		const served = [
			'get /tools',
			'get /tools/{name}',
			'post /mcp',
			'post /mcp/read-only',
			'post /tools/{name}/invoke',
			'post /tools/{name}/target',
			'get /tokens',
			'post /token',
			'delete /token',
			'post /files',
			'post /member/profile-image',
			'post /agent/messages',
			'get /agent/replies',
			'get /diagnostics/{view}',
			'get /data-room/{companyID}',
			'get /data-room/{companyID}/website-preview',
			'get /data-room/public/{slug}',
			'get /data-room/links/{linkID}',
			'post /data-room/links/{linkID}',
			'post /tasks/invitations/{invitationID}',
			'get /tasks/shared/{companyID}',
			'get /people/{personID}/picture',
			'post /chat/completions',
			'post /messages',
			'post /responses',
			'get /models',
			'post /emails',
			'post /emails/batch',
			'get /emails/{id}'
		];
		expect(served.filter((operation) => !documented.has(operation))).toEqual([]);
	});
});

function posting(path: string, token: string, body: unknown): Request {
	return new Request(`https://space.example.test${path}`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
}

function eventOf(request: Request) {
	return { request, url: new URL(request.url), platform: undefined };
}

function resetting(token: string, body: unknown): Promise<RouteAnswer> {
	const event = eventOf(posting('/api/member/password-reset', token, body));
	return answerOf(() => Promise.resolve(resetPassword(event as unknown as Parameters<typeof resetPassword>[0])));
}

function removing(token: string, body: unknown): Promise<RouteAnswer> {
	const event = eventOf(posting('/api/member/remove', token, body));
	return answerOf(() => Promise.resolve(removeMember(event as unknown as Parameters<typeof removeMember>[0])));
}

function inviting(token: string, body: unknown): Promise<RouteAnswer> {
	const event = eventOf(posting('/api/member/invite', token, body));
	return answerOf(() => Promise.resolve(invitePerson(event as unknown as Parameters<typeof invitePerson>[0])));
}

describe('a personal access token does not administer the company', () => {
	test("an administrator's token resets nobody's password, whatever it may otherwise do", async () => {
		const { data: administrator } = await client
			.from('member')
			.select('id')
			.eq('company_id', companyID)
			.eq('is_admin', true)
			.single();
		const readOnly = await issuePersonalAccessToken(client, administrator!.id, 'administrator-reads', 'read');

		for (const token of [readOnly, administratorsToken]) {
			const answer = await resetting(token, { memberID });
			expect(answer.status).toBe(403);
		}
	});

	test("an administrator's write token withdraws nobody, raises nobody, resets no password and deletes no one's messages", async () => {
		const { data: administrator } = await client
			.from('member')
			.select('id')
			.eq('company_id', companyID)
			.eq('is_admin', true)
			.single();
		const writes = await issuePersonalAccessToken(client, administrator!.id, 'administrator-writes', 'write');

		for (const name of ['person_withdraw', 'person_password_reset', 'person_message_delete']) {
			const answer = await invoke(name, writes, { personHint: memberID });
			expect(answer.status).toBe(403);
		}
		expect((await invoke('person_administrator_update', writes, { personHint: memberID, isAdmin: true })).status).toBe(403);
		const { data: member } = await client.from('member').select('status').eq('id', memberID).single();
		expect(member!.status).not.toBe('withdrawn');
	});

	test("a read-only token does not issue the company's calendar feed", async () => {
		const { data: administrator } = await client
			.from('member')
			.select('id')
			.eq('company_id', companyID)
			.eq('is_admin', true)
			.single();
		const readOnly = await issuePersonalAccessToken(client, administrator!.id, 'administrator-reads-calendar', 'read');

		const answer = await invoke('calendar_subscription_add', readOnly, {});
		expect(answer.status).toBe(403);
	});
});

describe("the company's calendar subscription through the tools", () => {
	test('answers an address on the app it was asked through, and stops answering it once revoked', async () => {
		const made = await invoke('calendar_subscription_add', administratorsToken, {});
		expect(made.status).toBe(200);
		expect(String(resultOf(made).address)).toMatch(/^https:\/\/[^/]+\/calendar\/feed\/[0-9a-f]{64}\.ics$/);
		expect(resultOf(await invoke('calendar_subscription_get', holdersToken, {}))).toEqual({ registered: true });

		expect((await invoke('calendar_subscription_delete', administratorsToken, {})).status).toBe(200);
		expect(resultOf(await invoke('calendar_subscription_get', holdersToken, {}))).toEqual({ registered: false });
	});
});

describe('an administrator and another administrator', () => {
	let secondSession = '';
	let firstAdministratorID = '';

	beforeAll(async () => {
		const { data: first } = await client
			.from('member')
			.select('id')
			.eq('company_id', companyID)
			.eq('email', `${slug}-admin@example.test`)
			.single();
		firstAdministratorID = first!.id;
		const secondID = await addMember(client, companyID, `${slug}-second-admin@example.test`);
		await client.from('member').update({ is_admin: true, status: 'active' }).eq('id', secondID);
		secondSession = (await sessionForMember({ projectURL, serviceRoleKey, signingKey }, secondID)).accessToken;
	}, networkHookTimeout);

	test('resets a colleague\'s password, and refuses another administrator\'s', async () => {
		expect((await resetting(secondSession, { memberID })).status).toBe(200);
		expect((await resetting(secondSession, { memberID: firstAdministratorID })).status).toBe(403);
	});

	test('removes another administrator', async () => {
		const departingID = await addMember(client, companyID, `${slug}-departing-admin@example.test`);
		await client.from('member').update({ is_admin: true, status: 'active' }).eq('id', departingID);

		expect((await removing(secondSession, { memberID: departingID })).status).toBe(200);
		const { data: departing } = await client.from('member').select('status').eq('id', departingID).single();
		expect(departing!.status).toBe('withdrawn');
	});

	test('invites a colleague as an administrator', async () => {
		const answer = await inviting(secondSession, {
			email: `${slug}-promoted@example.test`,
			name: 'Promoted',
			isAdmin: true
		});
		expect(answer.status).toBe(200);
		const { data: promoted } = await client
			.from('member')
			.select('is_admin')
			.eq('email', `${slug}-promoted@example.test`)
			.single();
		expect(promoted).toEqual({ is_admin: true });
	});
});

describe('a share link preview', () => {
	test('shows a member exactly the documents the link for that circle shows', async () => {
		const shown = await asMember({ projectURL, publishableKey }, administratorSession).rpc('data_room_circle_categories', { target_company: companyID, target_circle: 'investor' });
		const inside = z.array(z.string()).parse(shown.data);
		const { data: categories } = await client.from('data_room_category').select('code').eq('company_id', companyID);
		const outside = (categories ?? []).map((category) => category.code).find((code) => !inside.includes(code) && code !== 'X');
		const children = new Set((categories ?? []).map((category) => category.code));
		const filing = inside.find((code) => code.length > 1 && children.has(code));
		if (!filing || !outside) throw new Error('the template has no investor category and no category outside it');
		await client.from('company_document').insert([
			{ company_id: companyID, document_type: 'report', title: 'Preview inside', category_code: filing },
			{ company_id: companyID, document_type: 'report', title: 'Preview outside', category_code: outside.length > 1 ? outside : filing }
		]);

		const preview = await previewAs(administratorSession, 'investor');
		const linkRequest = asking(`/data-room/links/${dataRoomLinkID}`, null);
		const link = await answerOf(() => Promise.resolve(readDataRoomLink({ request: linkRequest, url: new URL(linkRequest.url),
			params: { linkID: dataRoomLinkID }, platform: undefined, cookies: { get: () => dataRoomLinkCookie, set: () => {} },
			getClientAddress: () => '127.0.0.1' })));
		const titles = (answer: RouteAnswer) => z.object({ documents: z.array(z.object({ title: z.string() })) })
			.parse(answer.body).documents.map((document) => document.title).sort();

		expect(preview.status).toBe(200);
		expect(titles(preview)).toContain('Preview inside');
		expect(titles(preview)).toEqual(titles(link));
	});

	test('refuses a circle that reads more than the member may share', async () => {
		const preview = await previewAs(sessionToken, 'leadership');
		expect(preview.status).toBe(403);
	});
});

describe('the company a data room shows', () => {
	const companyOf = (body: unknown) => z.object({
		profile: z.record(z.string(), z.unknown()),
		metrics: z.array(z.object({ metric: z.string() }))
	}).parse(body);

	test('sends each reader only the fields of the categories they read', async () => {
		await client.from('company').update({ profile: { brandName: { en: 'Sample' }, capital: { amount: 1000, currency: 'USD' }, bankAccount: { en: 'Sample Bank 000' } } }).eq('id', companyID);
		await client.from('company_metric').insert({ company_id: companyID, metric: 'annualRevenue', period: '2025', basis: 'reported', amount: { amount: 1000, currency: 'USD' } });

		const member = companyOf((await companyAs(sessionToken)).body);
		const investor = companyOf(z.object({ company: z.unknown() }).parse((await previewAs(administratorSession, 'investor')).body).company);

		expect(Object.keys(member.profile)).toEqual(['brandName', 'employeeCount']);
		expect(member.metrics).toEqual([]);
		expect(Object.keys(investor.profile).sort()).toEqual(['brandName', 'capital']);
		expect(investor.metrics.map((metric) => metric.metric)).toEqual(['annualRevenue']);
	});
});

describe('a task invitation', () => {
	const guestEmail = `${slug}-task-guest@example.test`;
	const guestPassword = `guest-${crypto.randomUUID()}`;
	let guestSession = '';

	beforeAll(async () => {
		const vocabulary = { businesses: [{ name: 'Grant work' }, { name: 'Office' }], types: [] };
		const saved = await client.from('company').update({ task_vocabulary: vocabulary }).eq('id', companyID);
		if (saved.error) throw new Error(saved.error.message);
		const tasks = await client.from('task').insert([
			{ company_id: companyID, title: 'Grant interim report', status: 'in_progress', business: 'Grant work' },
			{ company_id: companyID, title: 'Office move quote', status: 'planned', business: 'Office' }
		]);
		if (tasks.error) throw new Error(tasks.error.message);
		const created = await client.auth.admin.createUser({ email: guestEmail, password: guestPassword, email_confirm: true });
		if (created.error) throw new Error(created.error.message);
		const signedIn = await createClient(projectURL, publishableKey, { auth: { persistSession: false } })
			.auth.signInWithPassword({ email: guestEmail, password: guestPassword });
		if (signedIn.error) throw new Error(signedIn.error.message);
		guestSession = signedIn.data.session.access_token;
	}, networkHookTimeout);

	afterAll(async () => {
		await client.from('task').delete().eq('company_id', companyID).in('business', ['Grant work', 'Office']);
		const { data } = await client.auth.admin.listUsers();
		const guest = data.users.find((user) => user.email === guestEmail);
		if (guest) await client.auth.admin.deleteUser(guest.id);
	}, networkHookTimeout);

	test('shows its recipient the invited business and nothing of another, until it is deleted', async () => {
		const refused = await invoke('task_invite', administratorsToken, { email: guestEmail, businesses: [] });
		expect(refused.status).toBe(400);

		const invited = await invoke('task_invite', administratorsToken, { email: guestEmail, businesses: ['Grant work'] });
		expect(invited.status).toBe(200);
		const invitationID = z.string().uuid().parse(resultOf(invited).invitationID);
		expect(resultOf(invited)).toEqual({ invitationID, sent: true });

		const listed = await invoke('task_invitation_list', administratorsToken, {});
		expect(resultOf(listed).invitations).toEqual([expect.objectContaining({ invitationID, email: guestEmail, businesses: ['Grant work'], acceptedAt: null })]);

		expect((await sharedTasksAs(guestSession)).status).toBe(403);
		expect((await acceptTaskInvitationAs(sessionToken, invitationID)).status).toBe(403);
		const accepted = await acceptTaskInvitationAs(guestSession, invitationID);
		expect(accepted).toEqual({ status: 200, body: { companyID } });

		const shared = await sharedTasksAs(guestSession);
		expect(shared.status).toBe(200);
		expect(JSON.stringify(shared.body)).not.toContain('Office');
		expect((shared.body as { tasks: { title: string }[] }).tasks.map((task) => task.title)).toEqual(['Grant interim report']);

		const deleted = await invoke('task_invitation_delete', administratorsToken, { invitationID });
		expect(resultOf(deleted)).toEqual({ invitationID });
		expect((await sharedTasksAs(guestSession)).status).toBe(403);
	}, networkHookTimeout);
});

describe('the public data room page', () => {
	afterAll(async () => {
		await client.from('company_field').update({ is_public: false }).eq('company_id', companyID).eq('kind', 'profile').eq('field', 'fiscalYearEnd');
	}, networkHookTimeout);

	test('is found by the company address and shows only what an administrator published', async () => {
		const found = await reachDocumented({ path: '/data-room/public/{slug}', method: 'get' }, '');
		expect(found).toEqual({ status: 200, body: { companyID } });

		const ambiguous = await invoke('dataroom_publication_update', administratorsToken, { isPublic: true });
		expect(ambiguous.status).toBe(400);
		const refused = await invoke('dataroom_publication_update', holdersToken, { kind: 'profile', field: 'fiscalYearEnd', isPublic: true });
		expect(refused.status).toBe(403);
		const published = await invoke('dataroom_publication_update', administratorsToken, { kind: 'profile', field: 'fiscalYearEnd', isPublic: true });
		expect(resultOf(published)).toEqual({ kind: 'profile', field: 'fiscalYearEnd', isPublic: true });
		const fields = z.array(z.object({ field: z.string(), isPublic: z.boolean() }))
			.parse(resultOf(await invoke('dataroom_get', administratorsToken, {})).fields);
		expect(fields.filter((field) => field.isPublic).map((field) => field.field)).toContain('fiscalYearEnd');

		const request = asking(`/data-room/${companyID}`, null);
		const anonymous = await answerOf(() => Promise.resolve(readDataRoom({ request, url: new URL(request.url),
			params: { companyID }, platform: undefined } as Parameters<typeof readDataRoom>[0])));
		expect(anonymous.status).toBe(200);
		expect((anonymous.body as { documents: unknown[] }).documents).toEqual([]);
	}, networkHookTimeout);

	test('previews the website a stranger is shown, and none of a website taken off the page', async () => {
		const website = 'https://website.example.com/';
		const { data: recorded } = await client.from('company').select('profile').eq('id', companyID).single();
		const profile = z.record(z.string(), z.unknown()).parse(recorded?.profile ?? {});
		await client.from('company').update({ profile: { ...profile, website } }).eq('id', companyID);
		const originalFetch = globalThis.fetch;
		const websiteReads: string[] = [];
		globalThis.fetch = createMockFetch(async (input, options) => {
			const address = input instanceof Request ? input.url : String(input);
			if (address !== website) return originalFetch(input, options);
			websiteReads.push(address);
			return new Response(
				'<title>Sample</title><meta property="og:title" content="Sample &amp; Co."><meta property="og:image" content="/cover.png">',
				{ headers: { 'content-type': 'text/html; charset=utf-8' } }
			);
		});
		try {
			expect(await websitePreviewAs(null)).toEqual({
				status: 200,
				body: { preview: { url: website, title: 'Sample & Co.', description: '', siteName: 'website.example.com', imageURL: 'https://website.example.com/cover.png', video: null } }
			});
			await invoke('dataroom_publication_update', administratorsToken, { kind: 'profile', field: 'website', isPublic: false });
			const readsBeforeWithdrawal = websiteReads.length;
			expect(await websitePreviewAs(null)).toEqual({ status: 200, body: { preview: null } });
			expect(websiteReads.length).toBe(readsBeforeWithdrawal);
		} finally {
			globalThis.fetch = originalFetch;
			await invoke('dataroom_publication_update', administratorsToken, { kind: 'profile', field: 'website', isPublic: true });
			await client.from('company').update({ profile }).eq('id', companyID);
		}
	}, networkHookTimeout);
});
