import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `person-time-zone-${Date.now()}`;
const companyZone = 'Asia/Seoul';
const ownZone = 'America/New_York';
const clockedAt = '2026-11-30T23:30:00Z';

let companyID = '';
let sampleID = '';
let adminID = '';
let sample: ReturnType<typeof asMember>;

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Person Time Zone Test', slug, country: 'KR', locale: 'ko', timezone: companyZone },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	adminID = provisioned.adminMemberID;
	sampleID = await addMember(client, companyID, `${slug}-sample@example.test`);
	await client.from('member').update({ name: '이샘플' }).eq('id', sampleID);
	const { data: account } = await client.auth.admin.createUser({ email: `${slug}-sample@example.test`, email_confirm: true });
	const userID = account.user?.id;
	if (!userID) throw new Error('the sample account was not created');
	await client.from('member').update({ user_id: userID, status: 'active' }).eq('id', sampleID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, sampleID);
	sample = asMember({ projectURL, publishableKey }, session.accessToken);
	const inserted = await client.from('attendance').insert({ member_id: sampleID, kind: 'clock_in', occurred_at: clockedAt });
	if (inserted.error) throw new Error(inserted.error.message);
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
	return heldToTheContract(name, await runToolOverTheRecord(sample, client, sampleID, name, input, new Date(), leavesTaskLabelsUndecided));
}

function resultOf<Result>(answer: { body: unknown }): Result {
	return (answer.body as { result: Result }).result;
}

describe('the zone a person keeps their day in', () => {
	test('is set by the person for themselves alone', async () => {
		const answered = await asSample('person_time_zone_update', { timeZone: ownZone });

		expect(answered.status).toBe(200);
		expect(resultOf<{ personID: string; timeZone: string }>(answered)).toEqual({ personID: sampleID, timeZone: ownZone });
		const { data: members } = await client.from('member').select('id, timezone').in('id', [sampleID, adminID]);
		expect(new Map((members ?? []).map((member) => [member.id, member.timezone]))).toEqual(
			new Map([[sampleID, ownZone], [adminID, null]])
		);
	});

	test('refuses a zone the record does not know', async () => {
		const refused = await asSample('person_time_zone_update', { timeZone: 'Nowhere/Sample_City' });

		expect(refused.status).toBe(422);
		const { data: member } = await client.from('member').select('timezone').eq('id', sampleID).single();
		expect(member?.timezone).toBe(ownZone);
	});

	test('decides the person\'s own today and the day and time of their records', async () => {
		const current = resultOf<{ timeZone: string }>(await asSample('attendance_current_get'));
		const listed = resultOf<{ attendance: { occurredAt: string; date: string; time: string }[] }>(
			await asSample('attendance_list', { from: '2026-11-29', to: '2026-12-02' })
		);

		expect(current.timeZone).toBe(ownZone);
		expect(listed.attendance.map(({ occurredAt, date, time }) => ({ occurredAt, date, time }))).toEqual([
			{ occurredAt: new Date(clockedAt).toISOString(), date: '2026-11-30', time: '18:30:00' }
		]);
	});

	test('cuts the days a person asks for in their own zone', async () => {
		const afternoonOfTheFirst = '2026-12-01T20:00:00Z';
		const inserted = await client.from('attendance').insert({ member_id: sampleID, kind: 'clock_out', occurred_at: afternoonOfTheFirst });
		if (inserted.error) throw new Error(inserted.error.message);

		const listed = resultOf<{ attendance: { occurredAt: string; date: string }[] }>(
			await asSample('attendance_list', { from: '2026-12-01', to: '2026-12-01' })
		);

		expect(listed.attendance.map(({ occurredAt, date }) => ({ occurredAt, date }))).toEqual([
			{ occurredAt: new Date(afternoonOfTheFirst).toISOString(), date: '2026-12-01' }
		]);
	});
});
