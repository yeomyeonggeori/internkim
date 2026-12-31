import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';
import type { AttendanceWorkStatusGetResult } from '../../src/lib/server/public-api/catalog/work-status';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `work-status-${Date.now()}`;
const wednesdayNoon = new Date('2026-08-26T03:00:00.000Z');
const week = { period: 'week', date: '2026-08-26' };

let companyID = '';
let sampleID = '';
let exampleID = '';
let adminID = '';
let sample: ReturnType<typeof asMember>;
let admin: ReturnType<typeof asMember>;

async function signedInMember(memberID: string, email: string): Promise<ReturnType<typeof asMember>> {
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user!.id, status: 'active' }).eq('id', memberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return asMember({ projectURL, publishableKey }, session.accessToken);
}

async function addNamed(name: string, handle: string): Promise<string> {
	const memberID = await addMember(client, companyID, `${slug}-${handle}@example.test`);
	await client.from('member').update({ name }).eq('id', memberID);
	return memberID;
}

function clocked(kind: 'clock_in' | 'clock_out', moment: string) {
	return { member_id: sampleID, kind, occurred_at: `${moment}+09:00`, location: kind === 'clock_in' ? '사무실' : null };
}

function dayOfLeave(status: 'approved' | 'requested', date: string, dayAfter: string) {
	return {
		member_id: exampleID, kind: 'annual', is_paid: true, is_deducted: true, days: -1, status,
		starts_at: `${date}T00:00:00+09:00`, ends_at: `${dayAfter}T00:00:00+09:00`
	};
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Work Status Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	adminID = provisioned.adminMemberID;
	await client.from('company').update({ work_locations: [{ name: '사무실' }] }).eq('id', companyID);
	sampleID = await addNamed('이샘플', 'sample');
	exampleID = await addNamed('박예시', 'example');
	const attendance = await client.from('attendance').insert([
		clocked('clock_in', '2026-08-24T09:00:00'),
		clocked('clock_out', '2026-08-24T18:00:00'),
		clocked('clock_in', '2026-08-25T09:00:00'),
		clocked('clock_out', '2026-08-25T20:00:00'),
		clocked('clock_in', '2026-08-26T09:00:00')
	]);
	const leave = await client.from('leave').insert([
		dayOfLeave('approved', '2026-08-28', '2026-08-29'),
		dayOfLeave('requested', '2026-08-27', '2026-08-28')
	]);
	if (attendance.error || leave.error) throw attendance.error ?? leave.error;
	sample = await signedInMember(sampleID, `${slug}-sample@example.test`);
	admin = await signedInMember(adminID, `${slug}-admin@example.test`);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function asSample(name: string, input: Record<string, unknown> = {}) {
	return heldToTheContract(name, await runToolOverTheRecord(sample, client, sampleID, name, input, wednesdayNoon, leavesTaskLabelsUndecided));
}

async function asAdmin(name: string, input: Record<string, unknown> = {}) {
	return heldToTheContract(name, await runToolOverTheRecord(admin, client, adminID, name, input, wednesdayNoon, leavesTaskLabelsUndecided));
}

function resultOf(answer: { body: unknown }): AttendanceWorkStatusGetResult {
	return (answer.body as { result: AttendanceWorkStatusGetResult }).result;
}

describe('hours worked against the work standard', () => {
	test("are the requester's own unless somebody else is named, with the open shift counted", async () => {
		const answered = resultOf(await asSample('attendance_work_status_get', week));

		expect(answered).toMatchObject({ periodStart: '2026-08-24', periodEnd: '2026-08-30', count: 1, totalCount: 1 });
		expect(answered.people[0]).toMatchObject({
			personID: sampleID,
			person: '이샘플',
			targetMinutes: 2400,
			workedMinutes: 1080,
			openShiftMinutes: 180,
			remainingMinutes: 1140,
			overtimeMinutes: 0,
			isWorking: true
		});
		expect(answered.people[0].days).toBeUndefined();
	});

	test('are answered day by day when asked, overtime on the day it was worked', async () => {
		const answered = resultOf(await asSample('attendance_work_status_get', { ...week, includeDays: true }));
		const days = answered.people[0].days ?? [];

		expect(days.map((day) => day.workedMinutes)).toEqual([480, 600, 0, 0, 0, 0, 0]);
		expect(days[1]).toMatchObject({ date: '2026-08-25', overtimeMinutes: 120, isWorkingDay: true });
		expect(days[5]).toMatchObject({ date: '2026-08-29', targetMinutes: 0, isWorkingDay: false });
	});

	test("take a colleague's approved leave off the target, and never the leave nobody has decided", async () => {
		const input = { ...week, personHints: ['박예시'], includeDays: true };
		const asColleague = resultOf(await asSample('attendance_work_status_get', input));

		expect(asColleague.people[0]).toMatchObject({ personID: exampleID, targetMinutes: 1920, leaveMinutes: 480, workedMinutes: 0 });
		expect(asColleague.people[0].days?.filter((day) => day.isOnLeave).map((day) => day.date)).toEqual(['2026-08-28']);
		expect(resultOf(await asAdmin('attendance_work_status_get', input))).toEqual(asColleague);
	});

	test('are read for everyone a page at a time', async () => {
		const first = resultOf(await asAdmin('attendance_work_status_get', { ...week, scope: 'all', limit: 2 }));
		const second = resultOf(await asAdmin('attendance_work_status_get', { ...week, scope: 'all', limit: 2, cursor: first.nextCursor }));

		expect(first.totalCount).toBe(3);
		expect(second.nextCursor).toBeUndefined();
		expect([...first.people, ...second.people].map((person) => person.personID).sort()).toEqual([adminID, exampleID, sampleID].sort());
	});

	test('are refused for a day that is not one', async () => {
		expect((await asSample('attendance_work_status_get', { period: 'day', date: '2026-02-30' })).status).toBe(400);
	});

	test('of a colleague are kept to administrators where the company keeps the team view to them', async () => {
		await asAdmin('company_settings_update', { teamViewVisibleToAll: false });
		try {
			expect((await asSample('attendance_work_status_get', { ...week, personHints: ['박예시'] })).status).toBe(403);
			expect((await asSample('attendance_work_status_get', { ...week, scope: 'all' })).status).toBe(403);
			expect((await asSample('attendance_work_status_get', week)).status).toBe(200);
			expect((await asAdmin('attendance_work_status_get', { ...week, personHints: ['박예시'] })).status).toBe(200);
		} finally {
			await asAdmin('company_settings_update', { teamViewVisibleToAll: true });
		}
	});
});
