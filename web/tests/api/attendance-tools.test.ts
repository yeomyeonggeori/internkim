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
const slug = `attendance-tools-${Date.now()}`;
const now = new Date();
const companyTimeZone = 'Asia/Seoul';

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

function dayShiftedBy(days: number): string {
	const shifted = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
	return shifted.toLocaleDateString('en-CA', { timeZone: companyTimeZone });
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Attendance Tools Test', slug, country: 'KR', locale: 'ko', timezone: companyTimeZone },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	adminID = provisioned.adminMemberID;
	await client.from('company').update({ work_locations: [{ name: '사무실' }, { name: '재택' }] }).eq('id', companyID);

	sampleID = await addMember(client, companyID, `${slug}-sample@example.test`);
	await client.from('member').update({ name: '이샘플' }).eq('id', sampleID);
	await client.from('member').update({ name: '최견본' }).eq('id', adminID);

	exampleID = await addMember(client, companyID, `${slug}-example@example.test`);
	await client.from('member').update({ name: '박예시' }).eq('id', exampleID);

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

function resultOf(answer: { body: unknown }): Record<string, unknown> {
	return (answer.body as { result: Record<string, unknown> }).result;
}

type AnsweredRecord = {
	occurredAt: string;
	eventID: string;
	person: string;
	time: string;
	originalDate: string | null;
	originalTime: string | null;
	reason: string | null;
};

describe('the attendance tools write a record and say when the company was told', () => {
	test('a record inside the three days is written without telling anybody', async () => {
		const added = await asSample('attendance_add', {
			kind: 'clock_in',
			date: dayShiftedBy(-1),
			time: '09:00',
			location: '사무실',
			reason: '출근 찍는 것을 잊었습니다'
		});
		expect(added.status).toBe(200);
		expect(resultOf(added).status).toBe('added');
		expect(resultOf(added).eventID).toBeString();
		expect(resultOf(added).backdated).toBe(false);
	});

	test('the list answers with what was written', async () => {
		const listed = await asSample('attendance_list', { from: dayShiftedBy(-10) });
		const attendance = resultOf(listed).attendance as { kind: string; time: string; person: string }[];
		expect(attendance).toHaveLength(1);
		expect(attendance[0].kind).toBe('clock_in');
		expect(attendance[0].time).toBe('09:00:00');
		expect(attendance[0].person).toBe('이샘플');
	});

	test('a record older than three days is an administrator to write, so the record asks one', async () => {
		const asked = await asSample('attendance_add', {
			kind: 'clock_in',
			date: dayShiftedBy(-30),
			time: '09:00',
			location: '재택',
			reason: '한 달 전 재택 출근 누락'
		});
		expect(asked.status).toBe(200);
		expect(resultOf(asked).status).toBe('asked');
		expect(resultOf(asked).eventID).toBeNull();

		const listed = await asSample('attendance_list', { from: dayShiftedBy(-40) });
		expect(resultOf(listed).count).toBe(1);
	});

	test('a clock with no day and no time is written at the moment it is called', async () => {
		const clocked = await asSample('attendance_add', { kind: 'clock_out' });
		expect(clocked.status).toBe(200);
		expect(resultOf(clocked).status).toBe('added');
		expect(resultOf(clocked).backdated).toBe(false);

		const removed = await asSample('attendance_delete', {
			eventHint: resultOf(clocked).eventID as string,
			reason: '방금 찍은 것을 되돌립니다'
		});
		expect(resultOf(removed).status).toBe('removed');
	});

	test('a record written by hand is taken without a reason', async () => {
		const written = await asSample('attendance_add', {
			kind: 'clock_out',
			date: dayShiftedBy(-1),
			time: '18:00'
		});
		expect(written.status).toBe(200);
		expect(resultOf(written).status).toBe('added');

		const removed = await asSample('attendance_delete', {
			eventHint: resultOf(written).eventID as string,
			reason: '손으로 넣은 기록을 되돌립니다'
		});
		expect(resultOf(removed).status).toBe('removed');
	});

	test('a hint that names nothing comes back with candidates rather than a guess', async () => {
		const missed = await asSample('attendance_update', {
			corrections: [{ eventHint: '있지도 않은 기록', time: '10:00' }],
			reason: '잘못된 힌트'
		});
		expect(missed.status).toBe(409);
		expect((missed.body as { candidates: string[] }).candidates).toEqual([]);
	});

	test('a correction inside the three days moves the record', async () => {
		const listed = await asSample('attendance_list', { from: dayShiftedBy(-10) });
		const [held] = resultOf(listed).attendance as { eventID: string }[];
		const corrected = await asSample('attendance_update', {
			corrections: [{ eventHint: held.eventID, time: '08:30' }],
			reason: '실제로는 8시 30분에 출근했습니다'
		});
		expect(resultOf(corrected).status).toBe('corrected');
		expect(resultOf(corrected).backdated).toBe(false);
		expect(resultOf(corrected).eventID).toBe(held.eventID);

		const again = await asSample('attendance_list', { from: dayShiftedBy(-10) });
		const [moved] = resultOf(again).attendance as { time: string; wasCorrected: boolean }[];
		expect(moved.time).toBe('08:30:00');
		expect(moved.wasCorrected).toBe(true);
	});

	test('a removal takes the record out of every read', async () => {
		const listed = await asSample('attendance_list', { from: dayShiftedBy(-10) });
		const [held] = resultOf(listed).attendance as { eventID: string }[];
		const removed = await asSample('attendance_delete', {
			eventHint: held.eventID,
			reason: '그날은 출근하지 않았습니다'
		});
		expect(resultOf(removed).status).toBe('removed');
		expect(resultOf(await asSample('attendance_list', { from: dayShiftedBy(-10) })).count).toBe(0);
	});

	test('an exact identifier resolves even outside the days a hint is scanned in', async () => {
		const added = await asAdmin('attendance_add', {
			personHint: '이샘플',
			kind: 'clock_in',
			date: dayShiftedBy(-120),
			time: '09:00',
			location: '사무실',
			reason: '넉 달 전 기록'
		});
		const eventID = resultOf(added).eventID as string;

		const corrected = await asAdmin('attendance_update', {
			corrections: [{ eventHint: eventID, time: '09:30' }],
			reason: '넉 달 전 기록의 시각 정정'
		});
		expect(corrected.status).toBe(200);
		expect(resultOf(corrected).status).toBe('corrected');
	});

	test('an administrator writes an old record for somebody else', async () => {
		const added = await asAdmin('attendance_add', {
			personHint: '이샘플',
			kind: 'clock_out',
			date: dayShiftedBy(-29),
			time: '18:00',
			reason: '관리자가 대신 기록합니다'
		});
		expect(resultOf(added).status).toBe('added');
	});
});

describe('the list shows what was written by hand', () => {
	let writtenID = '';
	let clockedID = '';

	test('a backdated write is found by asking for the records written by hand alone', async () => {
		const written = await asAdmin('attendance_add', {
			personHint: '박예시',
			kind: 'clock_in',
			date: dayShiftedBy(-45),
			time: '09:00',
			location: '사무실',
			reason: '관리자가 손으로 남긴 기록'
		});
		expect(resultOf(written).status).toBe('added');
		writtenID = resultOf(written).eventID as string;

		const listed = await asAdmin('attendance_list', {
			scope: 'all',
			from: dayShiftedBy(-60),
			handWrittenOnly: true
		});
		const found = (resultOf(listed).attendance as AnsweredRecord[]).find(
			(record) => record.eventID === writtenID
		);
		expect(found).toBeDefined();
		expect(found?.person).toBe('박예시');
		expect(found?.reason).toBe('관리자가 손으로 남긴 기록');
		expect(found?.originalDate).toBeNull();
		expect(found?.originalTime).toBeNull();
	});

	test('a record that was moved says the moment it was moved from', async () => {
		const corrected = await asAdmin('attendance_update', {
			corrections: [{ eventHint: writtenID, time: '08:00' }],
			reason: '실제로는 8시에 출근했습니다'
		});
		expect(resultOf(corrected).status).toBe('corrected');

		const listed = await asAdmin('attendance_list', {
			scope: 'all',
			from: dayShiftedBy(-60),
			handWrittenOnly: true
		});
		const found = (resultOf(listed).attendance as AnsweredRecord[]).find(
			(record) => record.eventID === writtenID
		);
		expect(found?.time).toBe('08:00:00');
		expect(found?.originalDate).toBe(dayShiftedBy(-45));
		expect(found?.originalTime).toBe('09:00:00');
	});

	test('a live clock is in the window and out of the records written by hand', async () => {
		const clocked = await asAdmin('attendance_add', { personHint: '박예시', kind: 'clock_out' });
		expect(resultOf(clocked).status).toBe('added');
		clockedID = resultOf(clocked).eventID as string;

		const everything = await asAdmin('attendance_list', {
			scope: 'all',
			from: dayShiftedBy(-60)
		});
		const everyID = (resultOf(everything).attendance as AnsweredRecord[]).map(
			(record) => record.eventID
		);
		expect(everyID).toContain(clockedID);
		expect(everyID).toContain(writtenID);

		const listed = await asAdmin('attendance_list', {
			scope: 'all',
			from: dayShiftedBy(-60),
			handWrittenOnly: true
		});
		const handWrittenID = (resultOf(listed).attendance as AnsweredRecord[]).map(
			(record) => record.eventID
		);
		expect(handWrittenID).not.toContain(clockedID);
		expect(handWrittenID).toContain(writtenID);
	});
});

// The attendance screens read every record in a month and lay them out against
// the clock, so a row has to say whose it is and the exact moment it happened,
// and the list has to say what time the record thinks it is.
describe('what the attendance screens need out of a list', () => {
	test('a row names the person by id and the moment as an instant', async () => {
		const written = resultOf(
			await asSample('attendance_add', {
				kind: 'clock_in',
				date: dayShiftedBy(-2),
				time: '08:15',
				location: '사무실',
				reason: '기록 누락'
			})
		);
		expect(written.status).toBe('added');

		const listed = resultOf(await asSample('attendance_list', { from: dayShiftedBy(-3) }));
		const row = (listed.attendance as Record<string, unknown>[]).find(
			(each) => each.eventID === written.eventID
		);
		expect(row?.personID).toBe(sampleID);
		expect(new Date(String(row?.occurredAt)).toISOString()).toBe(String(row?.occurredAt));
		expect(row?.originalOccurredAt).toBeNull();
	});

	test('the list carries the clock and the threshold a backdated write is judged against', async () => {
		const listed = resultOf(await asSample('attendance_list', { from: dayShiftedBy(-3) }));
		expect(new Date(String(listed.serverTime)).toISOString()).toBe(String(listed.serverTime));
		expect(listed.backdatedAfterMinutes).toBeGreaterThan(0);
		expect(Number.isInteger(listed.backdatedAfterMinutes)).toBe(true);
	});

	test('a corrected row says the moment it was moved from', async () => {
		const written = resultOf(
			await asAdmin('attendance_add', {
				personHint: '박예시',
				kind: 'clock_in',
				date: dayShiftedBy(-2),
				time: '10:00',
				location: '재택',
				reason: '대리 입력'
			})
		);
		await asAdmin('attendance_update', {
			corrections: [{ eventHint: written.eventID as string, time: '11:00' }],
			reason: '시간을 잘못 적었습니다'
		});

		const listed = resultOf(
			await asAdmin('attendance_list', { personHints: ['박예시'], from: dayShiftedBy(-3) })
		);
		const row = (listed.attendance as Record<string, unknown>[]).find(
			(each) => each.eventID === written.eventID
		);
		expect(row?.personID).toBe(exampleID);
		expect(row?.time).toBe('11:00:00');
		expect(row?.originalTime).toBe('10:00:00');
		expect(new Date(String(row?.originalOccurredAt)).toISOString()).toBe(
			String(row?.originalOccurredAt)
		);
	});
});


describe('compatible dashboard and change pages', () => {
 test('undo restores a location-only correction without deleting it and refuses a nonadministrator', async () => {
  const eventID=crypto.randomUUID();
  const date=dayShiftedBy(-5);
  const {error}=await client.from('attendance').insert({id:eventID,member_id:sampleID,kind:'clock_in',occurred_at:`${date}T08:00:00+09:00`,location:'사무실'});
  if(error) throw error;
  try {
   const corrected=await asAdmin('attendance_update',{corrections:[{eventHint:eventID,location:'재택'}],reasonCode:'location_correction'});
   expect(corrected.status).toBe(200);
   const {data:changed}=await client.from('attendance').select('changed_by,change_actor_recorded,change_previous_recorded,change_previous_location,location').eq('id',eventID).single();
   expect(changed).toMatchObject({changed_by:adminID,change_actor_recorded:true,change_previous_recorded:true,change_previous_location:'사무실',location:'재택'});
   expect((await asSample('attendance_update',{corrections:[{eventHint:eventID}],undoOnly:true})).status).toBe(403);
   expect((await asAdmin('attendance_update',{corrections:[{eventHint:eventID}],undoOnly:true})).status).toBe(200);
   const {data:restored}=await client.from('attendance').select('location,deleted_at,occurred_at,changed_by').eq('id',eventID).single();
   expect(restored).toMatchObject({location:'사무실',deleted_at:null,changed_by:adminID});
   expect(new Date(restored!.occurred_at).getTime()).toBe(new Date(`${date}T08:00:00+09:00`).getTime());
  } finally {
   await client.from('attendance').delete().eq('id',eventID);
  }
 });
 test('the dashboard includes true company totals while the legacy team answer keeps its shape', async () => {
  const rich=await asAdmin('attendance_team_dashboard_get',{pageKind:'teams',teamLimit:1});
  expect(rich.status).toBe(200);
  expect(resultOf(rich).companyName).toBe('Attendance Tools Test');
  expect(resultOf(rich).companySummary).toMatchObject({memberCount:2});
  const legacy=await asAdmin('attendance_team_page_get',{pageKind:'teams',teamLimit:1});
  expect(legacy.status).toBe(200);
  expect(resultOf(legacy)).not.toHaveProperty('companyName');
  expect(resultOf(legacy)).not.toHaveProperty('companySummary');
 });
 test('the change page retains actual administrator provenance and legacy history strips new metadata', async () => {
  const added=await asAdmin('attendance_add',{personHint:'이샘플',kind:'clock_in',date:dayShiftedBy(-2),time:'07:00',location:'사무실',reasonCode:'record_missing'});
  expect(added.status).toBe(200);
  const eventID=resultOf(added).eventID;
  const rich=await asAdmin('attendance_changes_page_get',{scope:'all',handWrittenOnly:true,pageOffset:0,pageLimit:24,selectedChangedByID:adminID,from:dayShiftedBy(-2),to:dayShiftedBy(-2)});
  expect(rich.status).toBe(200);
  const page=resultOf(rich);
  expect(page.totalCount).toBeGreaterThanOrEqual(1);
  expect(page.pageLimit).toBe(24);
  const row=(page.attendance as Record<string,unknown>[]).find(record=>record.eventID===eventID);
  expect(row).toMatchObject({changedByID:adminID,changedBySource:'observed',reason:'기록 누락'});
  const moved=await asAdmin('attendance_update',{corrections:[{eventHint:eventID,location:'재택'}],reasonCode:'location_correction'});
  expect(moved.status).toBe(200);
  const [newest]=resultOf(await asAdmin('attendance_changes_page_get',{scope:'all',limit:1})).attendance as Record<string,unknown>[];
  expect(newest).toMatchObject({eventID,location:'재택',originalLocation:'사무실',previousRecorded:true,changedByName:'최견본'});
  const first=resultOf(await asAdmin('attendance_changes_page_get',{scope:'all',limit:1}));
  const second=resultOf(await asAdmin('attendance_changes_page_get',{scope:'all',limit:1,cursor:first.nextCursor}));
  expect(second.pageOffset).toBe(1);
  expect((second.attendance as Record<string,unknown>[])[0]?.eventID).not.toBe(eventID);
  expect((await asAdmin('attendance_changes_page_get',{scope:'all',cursor:'nowhere'})).status).toBe(400);
  for (const input of [{scope:'all'},{}]) expect((await asSample('attendance_changes_page_get',input)).status).toBe(403);
  const legacy=resultOf(await asAdmin('attendance_list',{scope:'all',handWrittenOnly:true,from:dayShiftedBy(-2),to:dayShiftedBy(-2)}));
  expect(legacy).not.toHaveProperty('pageOffset');
  expect(legacy).not.toHaveProperty('pageLimit');
  const old=(legacy.attendance as Record<string,unknown>[]).find(record=>record.eventID===eventID);
  expect(old).toBeDefined();
  expect(old).not.toHaveProperty('changedByID');
 });
});

describe('attendance_list pages', () => {
	const seeded = 121;
	let pagedIDs: string[] = [];
	let seededIDs: string[] = [];

	beforeAll(async () => {
		pagedIDs = [
			await addMember(client, companyID, `${slug}-paged-one@example.test`),
			await addMember(client, companyID, `${slug}-paged-two@example.test`)
		];
		const firstMoment = Date.parse(`${dayShiftedBy(-20)}T09:00:00+09:00`);
		const rows = Array.from({ length: seeded }, (_, index) => {
			const turn = Math.floor(index / 2);
			return {
				id: crypto.randomUUID(),
				member_id: pagedIDs[index % 2],
				kind: turn % 2 ? 'clock_out' : 'clock_in',
				occurred_at: new Date(firstMoment + turn * 60 * 60 * 1000).toISOString(),
				location: turn % 2 ? null : '사무실'
			};
		});
		const { error } = await client.from('attendance').insert(rows);
		if (error) throw error;
		seededIDs = rows.map((row) => row.id);
	}, networkHookTimeout);

	test('walks from the newest page back, each page in time order, with nothing missed or repeated', async () => {
		const pages: { attendance: AnsweredRecord[]; totalCount: number; nextCursor?: string }[] = [];
		let cursor: string | undefined;
		do {
			const answered = await asAdmin('attendance_list', { personHints: pagedIDs, from: dayShiftedBy(-25), limit: 50, ...(cursor ? { cursor } : {}) });
			expect(answered.status).toBe(200);
			const page = resultOf(answered) as unknown as (typeof pages)[number];
			pages.push(page);
			cursor = page.nextCursor;
		} while (cursor);

		expect(pages.map((page) => page.attendance.length)).toEqual([50, 50, 21]);
		expect(pages.every((page) => page.totalCount === seeded)).toBe(true);
		for (const page of pages) {
			const moments = page.attendance.map((record) => record.occurredAt);
			expect(moments).toEqual(moments.toSorted());
		}
		const inTimeOrder = pages.toReversed().flatMap((page) => page.attendance);
		expect(new Set(inTimeOrder.map((record) => record.eventID)).size).toBe(seeded);
		expect(inTimeOrder.map((record) => record.eventID).toSorted()).toEqual(seededIDs.toSorted());
		const moments = inTimeOrder.map((record) => record.occurredAt);
		expect(moments).toEqual(moments.toSorted());
	});

	test('answers fifty records by default and says more remain', async () => {
		const page = resultOf(await asAdmin('attendance_list', { personHints: pagedIDs, from: dayShiftedBy(-25) }));
		expect(page.count).toBe(50);
		expect(page.totalCount).toBe(seeded);
		expect(typeof page.nextCursor).toBe('string');
	});

	test('counts only the records written by hand when asked for them', async () => {
		const page = resultOf(await asAdmin('attendance_list', { personHints: pagedIDs, from: dayShiftedBy(-25), handWrittenOnly: true }));
		expect(page.totalCount).toBe(0);
		expect(page.nextCursor).toBeUndefined();
	});

	test('refuses a cursor no attendance_list page gave', async () => {
		const answered = await asAdmin('attendance_list', { personHints: pagedIDs, cursor: 'not-a-cursor' });
		expect(answered.status).toBe(400);
	});
});

describe('a moment keeps its seconds', () => {
	const day = dayShiftedBy(-5);
	const email = `${slug}-seconds@example.test`;

	beforeAll(async () => {
		await addMember(client, companyID, email);
	}, networkHookTimeout);

	async function writeForExample(kind: string, time: string, location?: string) {
		const answer = await asAdmin('attendance_add', { personHint: email, kind, date: day, time, location, reason: '대리 입력' });
		expect(answer.body).toMatchObject({ result: { status: 'added' } });
		return resultOf(answer);
	}

	async function rowsOfTheDay() {
		const listed = resultOf(await asAdmin('attendance_list', { personHints: [email], from: day, to: day }));
		return listed.attendance as { eventID: string; kind: string; time: string; location: string | null }[];
	}

	test('a clock-in written a second after a clock-out lands after it', async () => {
		await writeForExample('clock_in', '09:30', '사무실');
		await writeForExample('clock_out', '20:49:25');
		const remote = await writeForExample('clock_in', '20:49:26', '재택');

		const rows = await rowsOfTheDay();
		expect(rows.map((row) => `${row.kind} ${row.time}`)).toEqual(['clock_in 09:30:00', 'clock_out 20:49:25', 'clock_in 20:49:26']);
		expect(rows.at(-1)?.eventID).toBe(remote.eventID as string);
	});

	test('correcting only the place keeps the second the record holds', async () => {
		const remote = (await rowsOfTheDay()).at(-1);
		await asAdmin('attendance_update', {
			corrections: [{ eventHint: remote?.eventID as string, location: '사무실' }],
			reason: '장소를 잘못 적었습니다'
		});

		const corrected = (await rowsOfTheDay()).find((row) => row.eventID === remote?.eventID);
		expect(corrected?.time).toBe('20:49:26');
		expect(corrected?.location).toBe('사무실');
	});
});
