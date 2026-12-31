import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';
import type { TaskReportGetResult } from '../../src/lib/server/public-api/catalog/task-report';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `task-report-${Date.now()}`;
const companies: string[] = [];
const accounts: string[] = [];
let sampleID = '';
let colleagueID = '';
let leaverID = '';
let sample: ReturnType<typeof asMember>;
let outsiderID = '';
let outsider: ReturnType<typeof asMember>;

async function companyCalled(name: string): Promise<string> {
	const { companyID } = await provisionCompany(
		client,
		{ name, slug: `${slug}-${name}`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-${name}@example.test`
	);
	companies.push(companyID);
	return companyID;
}

async function memberNamed(companyID: string, name: string, handle: string): Promise<string> {
	const email = `${slug}-${handle}@example.test`;
	const memberID = await addMember(client, companyID, email);
	const { data, error } = await client.auth.admin.createUser({ email, email_confirm: true });
	if (error) throw error;
	accounts.push(data.user.id);
	await client.from('member').update({ name, user_id: data.user.id, status: 'active' }).eq('id', memberID);
	return memberID;
}

async function callerFor(memberID: string) {
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return asMember({ projectURL, publishableKey }, session.accessToken);
}

type WrittenTask = { size: string; endsAt: string; business?: string; type?: string; status?: string; parent?: string; who: string[] };

async function taskWritten(companyID: string, { who, parent, endsAt, status = 'completed', ...fields }: WrittenTask): Promise<string> {
	const id = crypto.randomUUID();
	const written = await client.from('task').insert({
		id, company_id: companyID, title: 'Report fixture', status, starts_at: endsAt, ends_at: endsAt, parent_task_id: parent ?? null, ...fields
	});
	if (written.error) throw new Error(written.error.message);
	const participants = await client.from('task_participant').insert(who.map((member_id) => ({ task_id: id, member_id })));
	if (participants.error) throw new Error(participants.error.message);
	return id;
}

beforeAll(async () => {
	const companyID = await companyCalled('reported');
	sampleID = await memberNamed(companyID, '이샘플', 'sample');
	colleagueID = await memberNamed(companyID, '박예시', 'colleague');
	leaverID = await memberNamed(companyID, '최견본', 'leaver');
	await client.from('company').update({ task_vocabulary: { businesses: [{ name: '영업' }], types: [{ name: '문서' }] } }).eq('id', companyID);
	outsiderID = await memberNamed(await companyCalled('elsewhere'), '이웃', 'outsider');

	await taskWritten(companyID, { size: 'L', endsAt: '2020-03-09T15:30:00Z', business: '영업', type: '문서', who: [sampleID, colleagueID] });
	const parent = await taskWritten(companyID, { size: 'XXL', endsAt: '2020-03-11T03:00:00Z', who: [sampleID] });
	await taskWritten(companyID, { size: 'S', endsAt: '2020-03-11T03:00:00Z', parent, who: [sampleID] });
	const alone = await taskWritten(companyID, { size: 'M', endsAt: '2020-03-04T03:00:00Z', who: [colleagueID] });
	await taskWritten(companyID, { size: 'XL', endsAt: '2020-03-04T03:00:00Z', parent: alone, status: 'stopped', who: [colleagueID] });
	await taskWritten(companyID, { size: 'XL', endsAt: '2020-03-12T03:00:00Z', status: 'in_progress', who: [sampleID] });
	await client.from('member').update({ status: 'departed' }).eq('id', leaverID);

	sample = await callerFor(sampleID);
	outsider = await callerFor(outsiderID);
}, networkHookTimeout);

afterAll(async () => {
	for (const companyID of companies) await client.from('company').delete().eq('id', companyID);
	for (const account of accounts) await client.auth.admin.deleteUser(account);
}, networkHookTimeout);

async function run(name: string, input: Record<string, unknown>, caller = sample, callerID = sampleID): Promise<{ status: number; body: unknown }> {
	return heldToTheContract(name, await runToolOverTheRecord(caller, client, callerID, name, input, new Date(), leavesTaskLabelsUndecided));
}

function reportOf(answer: { status: number; body: unknown }): TaskReportGetResult {
	expect(answer).toMatchObject({ status: 200 });
	return (answer.body as { result: TaskReportGetResult }).result;
}

describe('the task report', () => {
	test('scores everyone still here from what they completed, on the day the company saw it end', async () => {
		const report = reportOf(await run('task_report_get', { date: '2020-03-13' }));

		expect(report).toMatchObject({ weekCode: '20W11', weekStart: '2020-03-09', weekEnd: '2020-03-15' });
		const scored = report.people.filter((person) => person.score > 0);
		expect(scored.map((person) => [person.name, person.weeklyDistancesKm, person.monthlyDistancesKm])).toEqual([
			['이샘플', [7, 0, 0, 0, 0], [7, 0, 0, 0, 0]],
			['박예시', [5, 3, 0, 0, 0], [8, 0, 0, 0, 0]]
		]);
		expect(report.people.map((person) => person.personID)).not.toContain(leaverID);
	});

	test('counts a task with work under it through that work alone', async () => {
		const report = reportOf(await run('task_report_get', { date: '2020-03-09' }));

		expect(report.days.map((day) => day.distanceKm)).toEqual([0, 5, 2, 0, 0, 0, 0]);
		expect(report.days[1].types).toEqual([{ name: '문서', distanceKm: 5 }]);
		expect(report.businesses).toEqual([{ name: '영업', distanceKm: 5 }, { name: '', distanceKm: 2 }]);
		expect(report.weeklyTrend).toEqual({ currentKm: [0, 5, 7, 7, 7, 7, 7], previousKm: [0, 0, 3, 3, 3, 3, 3] });
	});

	test('names what each size is worth beside the labels the company registered', async () => {
		const report = reportOf(await run('task_report_get', {}));

		expect(report.sizes.find((size) => size.name === 'M')).toMatchObject({ distanceKm: 3, maxHours: 8, score: 3 });
		expect(report.registeredLabels.businesses).toEqual([{ name: '영업' }]);
	});

	test('answers the people named and still averages the whole company', async () => {
		const everyone = reportOf(await run('task_report_get', { date: '2020-03-09' }));
		const named = reportOf(await run('task_report_get', { date: '2020-03-09', personHints: ['박예시'] }));

		expect(named.people.map((person) => person.personID)).toEqual([colleagueID]);
		expect(named.averageScore).toBe(everyone.averageScore);
	});

	test('refuses a day the calendar does not have', async () => {
		expect(await run('task_report_get', { date: '2020-02-31' })).toMatchObject({ status: 400 });
	});

	test('tells somebody of another company nothing about this one', async () => {
		const report = reportOf(await run('task_report_get', { date: '2020-03-09' }, outsider, outsiderID));

		expect(report.people.map((person) => person.personID)).not.toContain(sampleID);
		expect(report.weeklyTrend.currentKm.at(-1)).toBe(0);
	});
});
