import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';
import { defaultWorkPolicy, initialWorkPolicyEffectiveDate } from '../../src/lib/attendance/work-policy-defaults';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord, recordRunsTheTool } = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `leave-tools-${Date.now()}`;
const now = new Date('2026-08-26T03:00:00.000Z');
const grantedDays = 15;

let companyID = '';
let sampleID = '';
let adminID = '';
let sample: ReturnType<typeof asMember>;
let admin: ReturnType<typeof asMember>;

async function signedInMember(memberID: string, email: string): Promise<ReturnType<typeof asMember>> {
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user!.id, status: 'active' }).eq('id', memberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return asMember({ projectURL, publishableKey }, session.accessToken);
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Leave Tools Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	adminID = provisioned.adminMemberID;
	await client
		.from('company')
		.update({ work_locations: [{ name: '사무실' }] })
		.eq('id', companyID);

	sampleID = await addMember(client, companyID, `${slug}-sample@example.test`);
	await client.from('leave').insert(
		[adminID, sampleID].map((memberID) => ({
			member_id: memberID,
			kind: 'annual',
			is_paid: true,
			is_deducted: false,
			days: grantedDays,
			status: 'approved',
			granted_on: '1970-01-01',
			origin: 'manual'
		}))
	);
	await client.from('member').update({ name: '이샘플' }).eq('id', sampleID);
	await client.from('member').update({ name: '최견본' }).eq('id', adminID);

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
	return heldToTheContract(name, await runToolOverTheRecord(sample, client, sampleID, name, input, now, leavesTaskLabelsUndecided));
}

async function asAdmin(name: string, input: Record<string, unknown> = {}) {
	return heldToTheContract(name, await runToolOverTheRecord(admin, client, adminID, name, input, now, leavesTaskLabelsUndecided));
}

// The reader the attendance page uses, so a row this suite writes is held to
// the meaning that page reads it with.
function leaveCoversDay(days: number, row: { starts_at: string; ends_at: string }, day: string): boolean {
	const companyDay = (value: string) =>
		new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date(value));
	if (days > 0.5) return day >= companyDay(row.starts_at) && day < companyDay(row.ends_at);
	return day === companyDay(row.starts_at);
}

function resultOf(answer: { status: number; body: unknown }): Record<string, unknown> {
	expect(answer.status).toBe(200);
	return (answer.body as { result: Record<string, unknown> }).result;
}

type AnsweredBalance = {
	personID: string;
	personName: string;
	grantedDays: number | null;
	remainingDays: number | null;
	usedDays: number | null;
	reservedDays: number | null;
	tracking: string;
};

const anHour = 60 * 60 * 1000;

// The record clocks a return in against its own clock, not the fixed moment
// the rest of this suite reads dates at.
function momentShiftedBy(milliseconds: number): string {
	return new Date(Date.now() + milliseconds).toISOString();
}

function todayWhereTheCompanyIs(): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

function balancesOf(answer: { status: number; body: unknown }): AnsweredBalance[] {
	return resultOf(answer).balances as AnsweredBalance[];
}

function theOnlyBalanceIn(answer: { status: number; body: unknown }): AnsweredBalance {
	const balances = balancesOf(answer);
	expect(balances).toHaveLength(1);
	return balances[0];
}

describe('which leave tools run over the record', () => {
	test('are the six of them', () => {
		for (const name of [
			'leave_list',
			'leave_balance',
			'leave_request',
			'leave_decide',
			'leave_grant_set',
			'leave_return_early'
		]) {
			expect(recordRunsTheTool(name)).toBe(true);
		}
	});
});

describe('a leave the record has not decided', () => {
	test('is filed as requested, against the kind the company registers', async () => {
		const filed = resultOf(
			await asSample('leave_request', {
				kind: '연차',
				startsAt: '2026-09-01',
				endsAt: '2026-09-02',
				days: 2,
				note: '가족 여행'
			})
		);

		expect(filed.status).toBe('requested');
		expect(filed.person).toBe('이샘플');
		expect(filed.kind).toBe('연차');
		expect(filed.days).toBe(2);
		expect(filed.isPaid).toBe(true);
		expect(filed.isDeducted).toBe(true);
		expect(filed.startDate).toBe('2026-09-01');
		expect(filed.endDate).toBe('2026-09-02');
	});

	test('covering whole days, it ends at the midnight after the last of them', async () => {
		const filed = resultOf(
			await asSample('leave_request', { kind: '연차', startsAt: '2026-06-01', endsAt: '2026-06-01', days: 1 })
		);
		expect(filed.endDate).toBe('2026-06-01');

		const { data } = await client
			.from('leave')
			.select('starts_at, ends_at')
			.eq('id', filed.leaveID as string)
			.single<{ starts_at: string; ends_at: string }>();
		expect(data!.starts_at).toBe('2026-05-31T15:00:00+00:00');
		expect(data!.ends_at).toBe('2026-06-01T15:00:00+00:00');
		expect(leaveCoversDay(1, data!, '2026-06-01')).toBe(true);
	});

	test('covering part of one day, it ends at the clock time it ends at', async () => {
		const filed = resultOf(
			await asSample('leave_request', {
				kind: '연차',
				startsAt: '2026-06-08T09:00:00+09:00',
				endsAt: '2026-06-08T14:00:00+09:00',
				days: 0.5
			})
		);
		expect(filed.endDate).toBe('2026-06-08');

		const { data } = await client
			.from('leave')
			.select('ends_at')
			.eq('id', filed.leaveID as string)
			.single<{ ends_at: string }>();
		expect(data!.ends_at).toBe('2026-06-08T05:00:00+00:00');
	});

	test('spends nothing until somebody decides it', async () => {
		const balance = theOnlyBalanceIn(await asSample('leave_balance', { year: 2026 }));
		expect(balance.grantedDays).toBe(grantedDays);
		expect(balance.remainingDays).toBe(grantedDays);
		expect(balance.tracking).toBe('managed');
	});

	test('is refused a kind the company does not register, and told which it has', async () => {
		const answer = await asSample('leave_request', {
			kind: '안식년',
			startsAt: '2026-10-01',
			endsAt: '2026-10-01',
			days: 1
		});

		expect(answer.status).toBe(409);
		expect((answer.body as { registered: string[] }).registered).toContain('연차');
	});
});

describe('deciding a leave', () => {
	test('is refused to the person who asked for it', async () => {
		const answer = await asSample('leave_decide', { leaveHint: '이샘플 · 연차 · 2026-09-01', decision: 'approved' });
		expect(answer.status).not.toBe(200);
	});

	test('an administrator approves it, and the balance follows', async () => {
		const decided = resultOf(
			await asAdmin('leave_decide', { leaveHint: '이샘플 · 연차 · 2026-09-01', decision: 'approved' })
		);
		expect(decided.status).toBe('approved');

		const balance = theOnlyBalanceIn(await asSample('leave_balance', { year: 2026 }));
		expect(balance.remainingDays).toBe(grantedDays - 2);
		expect(balance.usedDays).toBe(2);
	});

	test('moves a leave filed for the wrong year onto the right one', async () => {
		const filed = resultOf(
			await asSample('leave_request', { kind: '연차', startsAt: '2025-06-05', endsAt: '2025-06-05', days: 1 })
		);
		expect(filed.startDate).toBe('2025-06-05');

		const moved = resultOf(
			await asAdmin('leave_update', {
				leaveHint: filed.leaveID as string,
				startsAt: '2026-06-05',
				endsAt: '2026-06-05'
			})
		);
		expect(moved.leaveID).toBe(filed.leaveID);
		expect(moved.startDate).toBe('2026-06-05');
		expect(moved.endDate).toBe('2026-06-05');
		expect(moved.days).toBe(1);

		const listed = resultOf(await asSample('leave_list', { from: '2026-06-01', to: '2026-06-30' }));
		const leave = listed.leave as { leaveID: string }[];
		expect(leave.some((row) => row.leaveID === filed.leaveID)).toBe(true);
	});

	test('takes a leave back out of the record entirely', async () => {
		const filed = resultOf(
			await asSample('leave_request', { kind: '연차', startsAt: '2026-07-06', endsAt: '2026-07-06', days: 1 })
		);

		const taken = resultOf(await asSample('leave_delete', { leaveHint: filed.leaveID as string }));
		expect(taken.leaveID).toBe(filed.leaveID);

		const listed = resultOf(await asSample('leave_list', { from: '2026-07-01', to: '2026-07-31' }));
		const leave = listed.leave as { leaveID: string }[];
		expect(leave.some((row) => row.leaveID === filed.leaveID)).toBe(false);
	});

	test('refuses a hint two rows answer to, and names them', async () => {
		await asSample('leave_request', { kind: '연차', startsAt: '2026-11-02', endsAt: '2026-11-02', days: 1 });
		await asSample('leave_request', { kind: '연차', startsAt: '2026-11-09', endsAt: '2026-11-09', days: 1 });

		const answer = await asAdmin('leave_decide', { leaveHint: '이샘플 · 연차 · 2026-11', decision: 'approved' });
		expect(answer.status).toBe(409);
		expect((answer.body as { candidates: string[] }).candidates.length).toBe(2);
		expect(answer.body).toMatchObject({
			errorCode: 'leave_not_found',
			failureStage: 'target_resolution',
			retryable: true,
			safeRetry: true
		});
	});
});

describe('listing leave', () => {
	test('answers the requester their own, newest first', async () => {
		const listed = resultOf(await asSample('leave_list'));
		const leave = listed.leave as { startDate: string; person: string }[];
		expect(listed.scope).toBe('person');
		expect(leave.every((row) => row.person === '이샘플')).toBe(true);
		expect(leave[0].startDate).toBe('2026-11-09');
		expect(listed.registeredKinds).toContain('연차');
	});

	test('narrows to a window and to a status', async () => {
		const inSeptember = resultOf(await asSample('leave_list', { from: '2026-09-01', to: '2026-09-30' }));
		expect(inSeptember.count).toBe(1);

		const approved = resultOf(await asSample('leave_list', { status: 'approved' }));
		expect((approved.leave as { status: string }[]).every((row) => row.status === 'approved')).toBe(true);
		expect(approved.count).toBe(1);
	});
});

// The attendance screens draw a part of a day against the working hours and key
// every row by the person it belongs to, and neither a display name nor a date
// can say either.
describe('what the leave screens need out of an answer', () => {
	test('a row names the person and the kind by id and says the moments it covers', async () => {
		const filed = resultOf(
			await asSample('leave_request', {
				kind: '연차',
				startsAt: '2026-07-06T09:00:00+09:00',
				endsAt: '2026-07-06T14:00:00+09:00',
				days: 0.5
			})
		);

		expect(filed.personID).toBe(sampleID);
		expect(filed.kindID).toBeString();
		expect(filed.kindID).not.toBe('');
		expect(new Date(String(filed.startsAt)).toISOString()).toBe('2026-07-06T00:00:00.000Z');
		expect(new Date(String(filed.endsAt)).toISOString()).toBe('2026-07-06T05:00:00.000Z');

		const listed = resultOf(await asSample('leave_list', { from: '2026-07-01', to: '2026-07-31' }));
		const row = (listed.leave as Record<string, unknown>[]).find(
			(each) => each.leaveID === filed.leaveID
		);
		expect(row?.personID).toBe(sampleID);
		expect(row?.kindID).toBe(filed.kindID);
		expect(row?.startsAt).toBe(filed.startsAt);
		expect(row?.endsAt).toBe(filed.endsAt);
	});

	test('an administrator files leave for somebody else and decides it', async () => {
		const filed = resultOf(
			await asAdmin('leave_request', {
				personHint: '이샘플',
				kind: '연차',
				startsAt: '2026-07-20',
				endsAt: '2026-07-21',
				days: 2,
				note: '지난 휴가를 뒤늦게 기록합니다'
			})
		);
		expect(filed.personID).toBe(sampleID);
		expect(filed.status).toBe('requested');

		const decided = resultOf(
			await asAdmin('leave_decide', { leaveHint: filed.leaveID as string, decision: 'approved' })
		);
		expect(decided.status).toBe('approved');
		expect(decided.personID).toBe(sampleID);
	});

	test('a colleague may not file leave for anybody but themselves', async () => {
		const refused = await asSample('leave_request', {
			personHint: '최견본',
			kind: '연차',
			startsAt: '2026-07-27',
			endsAt: '2026-07-27',
			days: 1
		});
		expect(refused.status).toBeGreaterThanOrEqual(400);
	});
});

describe('what a person is entitled to', () => {
	test('is read for everybody in one call, an administrator asking', async () => {
		const answer = await asAdmin('leave_balance', { scope: 'all', year: 2026 });
		expect(resultOf(answer).scope).toBe('everyone');

		const everybody = balancesOf(answer);
		expect(everybody.map((balance) => balance.personID).sort()).toEqual([adminID, sampleID].sort());
		expect(everybody.find((balance) => balance.personID === sampleID)?.grantedDays).toBe(grantedDays);
	});

	test('is read as null for the colleagues a colleague may not read', async () => {
		const everybody = balancesOf(await asSample('leave_balance', { scope: 'all', year: 2026 }));
		expect(everybody.find((balance) => balance.personID === sampleID)?.grantedDays).toBe(grantedDays);
		expect(everybody.find((balance) => balance.personID === adminID)?.grantedDays).toBeNull();
	});

	test('holds what still waits on a decision apart, for the person and an administrator only', async () => {
		const before = theOnlyBalanceIn(await asSample('leave_balance', { year: 2026 }));
		const filed = resultOf(await asSample('leave_request', { kind: '연차', startsAt: '2026-11-04', endsAt: '2026-11-05' }));

		const after = theOnlyBalanceIn(await asSample('leave_balance', { year: 2026 }));
		expect(after.reservedDays).toBe(Number(before.reservedDays) + 2);
		expect(after.remainingDays).toBe(before.remainingDays);
		expect(theOnlyBalanceIn(await asAdmin('leave_balance', { personHints: [sampleID], year: 2026 })).reservedDays).toBe(after.reservedDays);

		const ofTheAdministrator = theOnlyBalanceIn(await asSample('leave_balance', { personHints: [adminID], year: 2026 }));
		expect(ofTheAdministrator.usedDays).toBeNull();
		expect(ofTheAdministrator.reservedDays).toBeNull();
		await asSample('leave_delete', { leaveHint: filed.leaveID });
	});

	test('is set by an administrator, and the answer carries what it became', async () => {
		const written = resultOf(await asAdmin('leave_grant_set', { personHint: '이샘플', days: 20 }));
		expect(written.personID).toBe(sampleID);
		expect(written.grantedDays).toBe(20);

		expect(theOnlyBalanceIn(await asSample('leave_balance', { year: 2026 })).grantedDays).toBe(20);
	});

	test('is not a colleague to set, for anybody', async () => {
		expect((await asSample('leave_grant_set', { personHint: '이샘플', days: 30 })).status).toBe(403);
		expect((await asSample('leave_grant_set', { personHint: '최견본', days: 30 })).status).toBe(403);

		expect(theOnlyBalanceIn(await asSample('leave_balance', { year: 2026 })).grantedDays).toBe(20);
	});

	test('is refused a number of days below none, by the record that keeps it', async () => {
		const answered = await asAdmin('leave_grant_set', { personHint: '이샘플', days: -1 });
		expect(answered.status).toBe(422);
		expect((answered.body as { error: string }).error).toContain('leave days cannot be negative');
	});
});

describe('coming back from leave early', () => {
	test('stops the leave at this moment, gives the unspent days back, and clocks the person in', async () => {
		const covering = resultOf(
			await asSample('leave_request', {
				kind: '연차',
				startsAt: momentShiftedBy(-2 * anHour),
				endsAt: momentShiftedBy(6 * anHour),
				days: 0.5
			})
		);
		await asAdmin('leave_decide', { leaveHint: covering.leaveID as string, decision: 'approved' });

		const returned = resultOf(await asSample('leave_return_early', { location: '사무실' }));
		expect(returned.shortened).toBe(true);
		expect(returned.leaveID).toBe(covering.leaveID);
		expect(Number(returned.days)).toBeLessThan(0.5);
		expect(new Date(String(returned.endsAt)).toISOString()).toBe(String(returned.endsAt));

		const today = todayWhereTheCompanyIs();
		const clocked = resultOf(
			await asSample('attendance_list', { from: today, to: today, limit: 1 })
		);
		const attendance = clocked.attendance as { kind: string; location: string | null }[];
		expect(attendance[0].kind).toBe('clock_in');
		expect(attendance[0].location).toBe('사무실');
	});

	test('clocks somebody in who was not away, and says nothing was shortened', async () => {
		const returned = resultOf(await asAdmin('leave_return_early', {}));
		expect(returned.shortened).toBe(false);
		expect(returned.leaveID).toBeNull();
		expect(returned.days).toBeNull();

		const today = todayWhereTheCompanyIs();
		const clocked = resultOf(
			await asAdmin('attendance_list', { from: today, to: today, limit: 1 })
		);
		expect((clocked.attendance as { kind: string }[])[0].kind).toBe('clock_in');
	});
});

describe('a call that leaves the thing it acts on blank', () => {
	test('is told which kinds this company registers, not that a field is missing', async () => {
		const answered = await asSample('leave_request', {
			kind: '',
			startsAt: '2026-10-05',
			endsAt: '2026-10-05',
			days: 1
		});
		expect(answered.status).toBe(409);
		expect((answered.body as { registered: string[] }).registered).toContain('연차');
	});

	test('is refused by the resolver that reads every other hint', async () => {
		const answered = await asAdmin('leave_grant_set', { personHint: '', days: 10 });
		expect(answered.status).toBe(409);
		expect((answered.body as { errorCode: string }).errorCode).toBe('person_not_found');
	});
});

describe('a leave asked under autonomous work', () => {
	test('is taken without anyone deciding, asked by a colleague with their own session', async () => {
		const { data: company } = await client
			.from('company')
			.select('rules')
			.eq('id', companyID)
			.single<{ rules: Record<string, unknown> }>();
		const rules = company!.rules;
		await client
			.from('company')
			.update({ rules: { ...rules, attendanceWorkPolicy: { revisions: [{ ...defaultWorkPolicy(), workMode: 'autonomous', dailyTargetMinutes: 0, weeklyTargetMinutes: 0, coreTimeEnabled: false, coreStartTime: '', coreEndTime: '', effectiveDate: initialWorkPolicyEffectiveDate }] } } })
			.eq('id', companyID);

		try {
			const taken = resultOf(
				await asSample('leave_request', {
					kind: '연차',
					startsAt: '2026-10-14',
					endsAt: '2026-10-14',
					days: 1,
					note: '개인 일정'
				})
			);
			expect(taken.status).toBe('approved');
		} finally {
			await client.from('company').update({ rules }).eq('id', companyID);
		}
	});
});

describe('an approved leave that has not started', () => {
	async function approvedLeaveOn(day: string): Promise<string> {
		const filed = resultOf(await asSample('leave_request', { kind: '연차', startsAt: day, endsAt: day, days: 1 }));
		resultOf(await asAdmin('leave_decide', { leaveHint: filed.leaveID as string, decision: 'approved' }));
		return filed.leaveID as string;
	}

	async function leaveListedIn(window: { from: string; to: string }): Promise<{ leaveID: string; status: string }[]> {
		return resultOf(await asSample('leave_list', window)).leave as { leaveID: string; status: string }[];
	}

	test('moves to other days once the request that replaces it is approved', async () => {
		const originalID = await approvedLeaveOn('2027-03-02');

		const asked = resultOf(
			await asSample('leave_request', {
				kind: '연차',
				startsAt: '2027-03-09',
				endsAt: '2027-03-09',
				days: 1,
				originalLeaveHint: originalID
			})
		);
		expect(asked).toMatchObject({
			status: 'requested',
			originalLeaveID: originalID,
			replacedLeave: { leaveID: originalID, startDate: '2027-03-02', endDate: '2027-03-02' }
		});
		const waiting = await leaveListedIn({ from: '2027-03-01', to: '2027-03-31' });
		expect(waiting.find((row) => row.leaveID === originalID)?.status).toBe('approved');

		resultOf(await asAdmin('leave_decide', { leaveHint: asked.leaveID as string, decision: 'approved' }));
		const moved = await leaveListedIn({ from: '2027-03-01', to: '2027-03-31' });
		expect(moved.some((row) => row.leaveID === originalID)).toBe(false);
		expect(moved.find((row) => row.leaveID === asked.leaveID)?.status).toBe('approved');
	});

	test('stays as it was when the request that replaces it is rejected', async () => {
		const originalID = await approvedLeaveOn('2027-04-06');
		const asked = resultOf(
			await asSample('leave_request', {
				kind: '연차',
				startsAt: '2027-04-13',
				endsAt: '2027-04-13',
				days: 1,
				originalLeaveHint: originalID
			})
		);

		resultOf(await asAdmin('leave_decide', { leaveHint: asked.leaveID as string, decision: 'rejected' }));
		const kept = await leaveListedIn({ from: '2027-04-01', to: '2027-04-30' });
		expect(kept.find((row) => row.leaveID === originalID)?.status).toBe('approved');
	});

	test('is moved by an administrator, and the answer says where it was', async () => {
		const approvedID = await approvedLeaveOn('2027-06-01');

		const moved = resultOf(
			await asAdmin('leave_update', {
				leaveHint: approvedID,
				startsAt: '2027-06-08',
				endsAt: '2027-06-08',
				reason: '일정 변경'
			})
		);
		expect(moved).toMatchObject({
			leaveID: approvedID,
			startDate: '2027-06-08',
			replacedLeave: { leaveID: approvedID, startDate: '2027-06-01', endDate: '2027-06-01' }
		});
	});

	test('is taken back by the person it belongs to', async () => {
		const approvedID = await approvedLeaveOn('2027-05-04');

		const taken = resultOf(await asSample('leave_delete', { leaveHint: approvedID }));
		expect(taken).toMatchObject({ leaveID: approvedID, status: 'approved' });
		const left = await leaveListedIn({ from: '2027-05-01', to: '2027-05-31' });
		expect(left.some((row) => row.leaveID === approvedID)).toBe(false);
	});
});

describe('leave_list read a page at a time', () => {
	test('walks every row newest first, once, and says when no page is left', async () => {
		const days = ['2027-02-02', '2027-02-16', '2027-02-23'];
		for (const day of days) {
			resultOf(await asSample('leave_request', { kind: '연차', startsAt: day, endsAt: day, days: 1 }));
		}
		const window = { from: '2027-02-01', to: '2027-02-28' };

		const first = resultOf(await asSample('leave_list', { ...window, limit: 2 }));
		const second = resultOf(await asSample('leave_list', { ...window, limit: 2, cursor: first.nextCursor }));
		const starts = [first, second].flatMap((page) => (page.leave as { startDate: string }[]).map((row) => row.startDate));

		expect(first.totalCount).toBe(3);
		expect(first.count).toBe(2);
		expect(starts).toEqual([...days].reverse());
		expect(second.nextCursor).toBeUndefined();
	});

	test('refuses a cursor no result gave', async () => {
		const refused = await asSample('leave_list', { cursor: 'not-a-cursor' });
		expect(refused.status).toBe(400);
	});
});

describe('a whole-day leave', () => {
	test('consumes the working days it covers, not the span: Friday to Monday is two', async () => {
		const filed = resultOf(
			await asSample('leave_request', { kind: '연차', startsAt: '2026-11-13', endsAt: '2026-11-16' })
		);
		expect(filed.days).toBe(2);
		expect(filed.startDate).toBe('2026-11-13');
		expect(filed.endDate).toBe('2026-11-16');
	});

	test('is counted before it is filed, with the days it leaves out and why', async () => {
		const counted = resultOf(await asSample('leave_working_days_get', { from: '2026-10-08', to: '2026-10-12' }));

		expect(counted).toEqual({
			days: 2,
			workingDates: ['2026-10-08', '2026-10-12'],
			excludedDates: [
				{ date: '2026-10-09', reason: 'holiday' },
				{ date: '2026-10-10', reason: 'nonWorkingDay' },
				{ date: '2026-10-11', reason: 'nonWorkingDay' }
			]
		});
		const filed = resultOf(await asSample('leave_list', { from: '2026-10-08', to: '2026-10-12' }));
		expect(filed.leave).toEqual([]);
	});

	test('counts none over a weekend, and refuses dates that make no span', async () => {
		expect(resultOf(await asSample('leave_working_days_get', { from: '2026-12-05', to: '2026-12-06' })).days).toBe(0);
		expect((await asSample('leave_working_days_get', { from: '2026-12-06', to: '2026-12-05' })).status).toBe(400);
		expect((await asSample('leave_working_days_get', { from: '2026-12-32', to: '2026-12-32' })).status).toBe(400);
	});

	test('is counted by the record whatever number a caller still sends', async () => {
		const filed = resultOf(
			await asSample('leave_request', { kind: '연차', startsAt: '2026-11-20', endsAt: '2026-11-23', days: 4 })
		);
		expect(filed.days).toBe(2);
	});

	test('leaves out a company holiday', async () => {
		resultOf(await asAdmin('company_holiday_add', { date: '2026-12-01', name: '창립기념일' }));
		try {
			const filed = resultOf(
				await asSample('leave_request', { kind: '연차', startsAt: '2026-11-30', endsAt: '2026-12-02' })
			);
			expect(filed.days).toBe(2);
		} finally {
			resultOf(await asAdmin('company_holiday_delete', { holidayHint: '2026-12-01' }));
		}
	});

	test('covering only a weekend is refused', async () => {
		const refused = await asSample('leave_request', { kind: '연차', startsAt: '2026-12-05', endsAt: '2026-12-06' });
		expect(refused.status).toBe(400);
	});

	test('moved to other days is counted again', async () => {
		const filed = resultOf(
			await asSample('leave_request', { kind: '연차', startsAt: '2026-12-07', endsAt: '2026-12-07' })
		);
		const moved = resultOf(
			await asSample('leave_update', { leaveHint: filed.leaveID, startsAt: '2026-12-10', endsAt: '2026-12-14' })
		);
		expect(moved.days).toBe(3);
	});
});
