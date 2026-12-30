import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { addMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { asMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import catalog from '../../../pkg/capabilityprotocol/generated/capability-tools.json';
import { dayIn } from '../../src/lib/server/public-api/record/days';
import { toolInputRecovered } from '../../src/lib/server/public-api/tool-input';
import { capabilityToolInputSchema } from '../../src/lib/server/public-api/catalog/tools';
import { taskOf } from '../../src/lib/task/task-state';
import { taskWeekOfDate } from '../../src/lib/task/task-week-code';
import type { RecordTask } from '../../src/lib/task/task-record';
import { buildTaskChildProgress } from '../../src/routes/task/task-relationships';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided, type DecidedTaskLabels, type TaskLabelDraft } from '../../src/lib/server/public-api/record/task-labels';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const {
	previewToolOverTheRecord,
	runToolOverTheRecord,
	recordRunsTheTool,
	toolsTheRecordRuns,
	recordToolsWithoutAnImplementation,
	inputSchemaTheRecordReads
} = await import('../../src/lib/server/public-api/record');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `record-tools-${Date.now()}`;
const companyDay = dayIn('Asia/Seoul', new Date());

function dayAround(days: number): string {
	return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

let companyID = '';
let sampleID = '';
let exampleID = '';
let caller: ReturnType<typeof asMember>;

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Record Tools Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;

	sampleID = await addMember(client, companyID, `${slug}-sample@example.test`);
	exampleID = await addMember(client, companyID, `${slug}-example@example.test`);
	await client.from('member').update({ name: '이샘플' }).eq('id', sampleID);
	await client.from('member').update({ name: '박예시' }).eq('id', exampleID);
	await client
		.from('company')
		.update({ task_vocabulary: { businesses: [{ name: '영업' }, { name: '개발' }], types: [{ name: '문서' }] } })
		.eq('id', companyID);

	const { data: account } = await client.auth.admin.createUser({
		email: `${slug}-sample@example.test`,
		email_confirm: true
	});
	await client.from('member').update({ user_id: account.user!.id, status: 'active' }).eq('id', sampleID);

	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, sampleID);
	caller = asMember({ projectURL, publishableKey }, session.accessToken);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function run(name: string, input: Record<string, unknown> = {}) {
	return heldToTheContract(name, await runToolOverTheRecord(caller, client, sampleID, name, input, new Date(), leavesTaskLabelsUndecided));
}

async function runDecidingLabels(
	name: string,
	input: Record<string, unknown>,
	decided: DecidedTaskLabels,
	drafts: TaskLabelDraft[]
) {
	const decideTaskLabels = async (draft: TaskLabelDraft) => {
		drafts.push(draft);
		return decided;
	};
	return heldToTheContract(name, await runToolOverTheRecord(caller, client, sampleID, name, input, new Date(), decideTaskLabels));
}

function previewOf(name: string, input: Record<string, unknown>) {
	return previewToolOverTheRecord(caller, client, sampleID, name, input, new Date());
}

function resultOf(answer: { status: number; body: unknown }): Record<string, unknown> {
	expect({ status: answer.status, body: answer.status === 200 ? 'answered' : answer.body }).toEqual({ status: 200, body: 'answered' });
	return (answer.body as { result: Record<string, unknown> }).result;
}

describe('which tools run over the record', () => {
	test('are exactly the ones whose descriptor says the record answers them', () => {
		const answeredByTheRecord = catalog.tools
			.filter((tool) => tool.answeredBy === 'record')
			.map((tool) => tool.name)
			.sort();

		expect(answeredByTheRecord.length).toBeGreaterThan(0);
		expect([...toolsTheRecordRuns()].sort()).toEqual(answeredByTheRecord);
	});

	test('all have somewhere to run', () => {
		expect(recordToolsWithoutAnImplementation()).toEqual([]);
	});

	test('each read their input with the schema the catalog publishes for them, and no copy of it', () => {
		const readWithAnotherSchema = toolsTheRecordRuns().filter(
			(name) => inputSchemaTheRecordReads(name) !== capabilityToolInputSchema(name)
		);
		expect(readWithAnotherSchema).toEqual([]);
	});

	test('leave the tools the company machine runs to it', () => {
		for (const tool of catalog.tools) {
			expect(recordRunsTheTool(tool.name)).toBe(tool.answeredBy === 'record');
		}
	});
});

describe('a tool that breaks while it runs', () => {
	test('answers 500, because the fault is the server\'s and not the caller\'s', async () => {
		const answered = await runToolOverTheRecord(
			caller, client, sampleID, 'calendar_subscription_add', {}, new Date(), leavesTaskLabelsUndecided
		);
		expect(answered.status).toBe(500);
		expect((answered.body as { error: string }).error).toContain('calendar_subscription_add failed');
	});

	test('is refused 400 for an input its schema does not take, before anything runs', async () => {
		const answered = await runToolOverTheRecord(
			caller, client, sampleID, 'task_add', { title: 7 }, new Date(), leavesTaskLabelsUndecided
		);
		expect(answered.status).toBe(400);
		expect(answered.body).toMatchObject({ errorCode: 'invalid_input', retryable: true });
	});
});

describe('person_list', () => {
	test('answers the company from the record itself', async () => {
		const result = resultOf(await run('person_list'));
		const names = (result.people as { name: string }[]).map((person) => person.name);
		expect(names).toContain('이샘플');
		expect(names).toContain('박예시');
	});
});

describe('attendance_team_page_get', () => {
	test('answers a bounded team card from the caller company', async () => {
		const result = resultOf(await run('attendance_team_page_get', { pageKind: 'teams', teamLimit: 1 }));
		expect(result.companyID).toBe(companyID);
		expect(result.teamTotal).toBeGreaterThan(0);
		expect(result.teams).toHaveLength(1);
	});
});

describe('task_board_get over real company rows', () => {
	test('excludes 1501 historical rows, preserves every card across pages and counts only direct children', async () => {
		const boardWeek = taskWeekOfDate(new Date()).startISO;
		const prefix = `board-scaling-${Date.now()}`;
		const parentID = crypto.randomUUID();
		const children = [crypto.randomUUID(), crypto.randomUUID()];
		const grandchildID = crypto.randomUUID();
		const relevantIDs = Array.from({ length: 301 }, () => crypto.randomUUID());
		const historicalIDs = Array.from({ length: 1501 }, () => crypto.randomUUID());
		const allIDs = [parentID, ...children, grandchildID, ...relevantIDs, ...historicalIDs];
		const insert = async (rows: Record<string, unknown>[]) => {
			for (let offset = 0; offset < rows.length; offset += 500) {
				const { error } = await client.from('task').insert(rows.slice(offset, offset + 500));
				if (error) throw new Error(error.message);
			}
		};
		const row = (id: string, status: string, parentTaskID: string | null = null) => ({
			id, company_id: companyID, title: prefix, status, parent_task_id: parentTaskID,
			starts_at: status === 'completed' ? '2020-01-01T00:00:00Z' : null,
			ends_at: status === 'completed' ? '2020-01-02T00:00:00Z' : null
		});
		const boardIDs = async () => {
			const pages: Record<string, unknown>[] = [];
			let cursor: unknown;
			do {
				const page = resultOf(await run('task_board_get', { boardWeek, query: prefix, limit: 100, ...(cursor ? { cursor } : {}) }));
				pages.push(page);
				cursor = page.nextCursor;
			} while (cursor);
			const ids = pages.flatMap(page => (page.tasks as { taskID: string }[]).map(task => task.taskID));
			expect(new Set(ids).size).toBe(ids.length);
			expect(pages.every(page => page.totalCount === ids.length)).toBe(true);
			return { childProgress: pages.flatMap(page => page.childProgress as unknown[]), ids };
		};
		try {
			await insert([row(parentID, 'planned'), row(children[0], 'completed', parentID), row(children[1], 'paused', parentID), row(grandchildID, 'completed', children[0])]);
			for (const taskID of [parentID, ...children, grandchildID]) {
				const { error } = await client.from('task_participant').insert({ task_id: taskID, member_id: sampleID });
				if (error) throw new Error(error.message);
			}
			const small = await boardIDs();
			expect(small.ids.sort()).toEqual([parentID, children[1]].sort());
			await insert(historicalIDs.map(id => row(id, 'completed')));
			const afterHistory = await boardIDs();
			expect(afterHistory.ids.sort()).toEqual(small.ids.sort());
			await insert(relevantIDs.map(id => row(id, 'planned')));
			for (let offset = 0; offset < relevantIDs.length; offset += 500) {
				const { error } = await client.from('task_participant').insert(relevantIDs.slice(offset, offset + 500).map(taskID => ({ task_id: taskID, member_id: sampleID })));
				if (error) throw new Error(error.message);
			}
			const scaled = await boardIDs();
			expect(new Set(scaled.ids)).toEqual(new Set([parentID, children[1], ...relevantIDs]));
			expect(scaled.childProgress).toContainEqual({ parentTaskID: parentID, completed: 1, total: 2, percent: 50 });
		} finally {
			for (let offset = 0; offset < allIDs.length; offset += 100) {
				const { error } = await client.from('task').delete().in('id', allIDs.slice(offset, offset + 100));
				if (error) throw new Error(error.message);
			}
		}
	}, networkHookTimeout);

	test('shows a planned task in every week from its start week to its end week', async () => {
		const thisMonday = new Date(`${taskWeekOfDate(new Date()).startISO}T00:00:00Z`);
		const mondayOf = (weeksAhead: number) => new Date(thisMonday.getTime() + weeksAhead * 7 * 86_400_000);
		const wednesdayOf = (weeksAhead: number) => new Date(mondayOf(weeksAhead).getTime() + 2 * 86_400_000 + 12 * 3_600_000).toISOString();
		const prefix = `board-span-${Date.now()}`;
		const ids = {
			endsInTwoWeeks: crypto.randomUUID(),
			startsNextWeek: crypto.randomUUID(),
			startsNextWeekOpenEnded: crypto.randomUUID(),
			undated: crypto.randomUUID()
		};
		const rows = [
			{ id: ids.endsInTwoWeeks, starts_at: null, ends_at: wednesdayOf(2) },
			{ id: ids.startsNextWeek, starts_at: wednesdayOf(1), ends_at: wednesdayOf(1) },
			{ id: ids.startsNextWeekOpenEnded, starts_at: wednesdayOf(1), ends_at: null },
			{ id: ids.undated, starts_at: null, ends_at: null }
		].map(row => ({ ...row, company_id: companyID, title: prefix, status: 'planned' }));
		const plannedIn = async (weeksAhead: number) => {
			const boardWeek = mondayOf(weeksAhead).toISOString().slice(0, 10);
			const page = resultOf(await run('task_board_get', { boardWeek, query: prefix, limit: 100 }));
			return (page.tasks as { taskID: string }[]).map(task => task.taskID).sort();
		};
		try {
			const { error } = await client.from('task').insert(rows);
			if (error) throw new Error(error.message);
			const participants = await client.from('task_participant').insert(rows.map(row => ({ task_id: row.id, member_id: sampleID })));
			if (participants.error) throw new Error(participants.error.message);
			expect(await plannedIn(0)).toEqual([ids.endsInTwoWeeks, ids.undated].sort());
			expect(await plannedIn(1)).toEqual(Object.values(ids).sort());
			expect(await plannedIn(2)).toEqual([ids.endsInTwoWeeks, ids.startsNextWeekOpenEnded, ids.undated].sort());
			expect(await plannedIn(3)).toEqual([ids.startsNextWeekOpenEnded, ids.undated].sort());
		} finally {
			const { error } = await client.from('task').delete().in('id', Object.values(ids));
			if (error) throw new Error(error.message);
		}
	}, networkHookTimeout);
});

describe('task_period_list over real company rows', () => {
	test('lists the tasks whose dates overlap the period, and only completed ones when asked', async () => {
		const prefix = `period-${Date.now()}`;
		const ids = {
			inside: crypto.randomUUID(), startsBefore: crypto.randomUUID(), endsAfter: crypto.randomUUID(),
			openEnded: crypto.randomUUID(), endsBefore: crypto.randomUUID(), startsAfter: crypto.randomUUID(), undated: crypto.randomUUID()
		};
		const row = (id: string, startsAt: string | null, endsAt: string | null, status = 'planned') => ({ id, company_id: companyID, title: prefix, status, starts_at: startsAt, ends_at: endsAt });
		const rows = [
			row(ids.inside, '2020-03-06T03:00:00Z', '2020-03-08T03:00:00Z', 'completed'),
			row(ids.startsBefore, '2020-02-20T03:00:00Z', '2020-03-05T03:00:00Z'),
			row(ids.endsAfter, '2020-03-15T03:00:00Z', '2020-03-30T03:00:00Z'),
			row(ids.openEnded, '2020-03-10T03:00:00Z', null),
			row(ids.endsBefore, '2020-02-01T03:00:00Z', '2020-03-01T03:00:00Z', 'completed'),
			row(ids.startsAfter, '2020-03-20T03:00:00Z', '2020-03-22T03:00:00Z'),
			row(ids.undated, null, null)
		];
		const listed = async (input: Record<string, unknown>) => {
			const page = resultOf(await run('task_period_list', { query: prefix, fromDate: '2020-03-04', toDate: '2020-03-17', ...input }));
			return (page.tasks as { taskID: string }[]).map(task => task.taskID).sort();
		};
		try {
			const { error } = await client.from('task').insert(rows);
			if (error) throw new Error(error.message);
			const participants = await client.from('task_participant').insert(rows.map(written => ({ task_id: written.id, member_id: sampleID })));
			if (participants.error) throw new Error(participants.error.message);
			expect(await listed({})).toEqual([ids.inside, ids.startsBefore, ids.endsAfter, ids.openEnded].sort());
			expect(await listed({ status: 'completed' })).toEqual([ids.inside]);
		} finally {
			const { error } = await client.from('task').delete().in('id', Object.values(ids));
			if (error) throw new Error(error.message);
		}
	}, networkHookTimeout);
});

describe('a task written through the record', () => {
	test('takes the business, type and size the company decides for labels it leaves out', async () => {
		const drafts: TaskLabelDraft[] = [];
		const decided: DecidedTaskLabels = { business: '영업', type: '문서', size: 'L' };
		const made = resultOf(
			await runDecidingLabels('task_add', { title: '거래처 제안서 작성' }, decided, drafts)
		);
		expect(drafts.map((draft) => [draft.title, draft.note])).toEqual([['거래처 제안서 작성', '']]);
		expect(drafts[0]?.businesses?.map((business) => business.name)).toEqual(['영업', '개발']);
		expect(drafts[0]?.types?.map((type) => type.name)).toEqual(['문서']);
		expect(made.business).toBe('영업');
		expect(made.type).toBe('문서');
		expect(made.size).toBe('L');
	});

	test('shows the decision only work a person filed, and the labels a person corrected', async () => {
		const examplesOf = (draft: TaskLabelDraft | undefined, business: string) =>
			draft?.businesses?.find((label) => label.name === business)?.examples ?? [];
		const decided: DecidedTaskLabels = { business: '영업', type: '', size: 'M' };

		await runDecidingLabels('task_add', { title: '결정기가 영업으로 고른 일' }, decided, []);
		await run('task_add', { title: '사람이 영업으로 고른 일', business: '영업' });
		const firstLook: TaskLabelDraft[] = [];
		await runDecidingLabels('task_add', { title: '예시를 보는 첫 일' }, decided, firstLook);

		expect(examplesOf(firstLook[0], '영업')).toContain('사람이 영업으로 고른 일');
		expect(examplesOf(firstLook[0], '영업')).not.toContain('결정기가 영업으로 고른 일');

		await run('task_update', { taskHint: '결정기가 영업으로 고른 일', business: '개발' });
		const secondLook: TaskLabelDraft[] = [];
		await runDecidingLabels('task_add', { title: '예시를 보는 둘째 일' }, decided, secondLook);

		expect(examplesOf(secondLook[0], '개발')).toContain('결정기가 영업으로 고른 일');
	});

	test('keeps a label the requester named over the decided one', async () => {
		const decided: DecidedTaskLabels = { business: '영업', type: '문서', size: 'L' };
		const made = resultOf(await runDecidingLabels('task_add', { title: '사내 위키 정리', size: 'S', business: '개발' }, decided, []));
		expect(made.size).toBe('S');
		expect(made.business).toBe('개발');
		expect(made.type).toBe('문서');
	});

	test('records work given only to someone else as requested by the requester', async () => {
		const made = resultOf(await run('task_add', { title: '거래처 방문 일정 잡기', participantPersonHints: ['박예시'] }));
		expect(made.status).toBe('requested');
		expect(made.requesterName).toBe('이샘플');
		expect(made.participantNames).toEqual(['박예시']);
	});

	test('keeps work the requester shares as their own', async () => {
		const made = resultOf(await run('task_add', { title: '분기 목표 합의', participantPersonHints: ['이샘플', '박예시'] }));
		expect(made.status).toBe('planned');
		expect(made.requesterID).toBe('');
	});

	test('refuses a member recording work only someone else holds as already done', async () => {
		const refused = await run('task_add', { title: '지난주 납품 확인', status: 'completed', participantPersonHints: ['박예시'] });
		expect(refused.status).toBe(403);
		expect((refused.body as { error: string }).error).toContain('added as a request');
	});

	test('records the requester’s own finished work with the people who shared it', async () => {
		const made = resultOf(
			await run('task_add', { title: '지난주 회의', status: 'completed', participantPersonHints: ['이샘플', '박예시'] })
		);
		expect(made.status).toBe('completed');
		expect(made.participantNames).toHaveLength(2);
		expect(made.participantNames).toEqual(expect.arrayContaining(['이샘플', '박예시']));
	});

	test('keeps an omitted estimate valid for the caller’s task', async () => {
		const made = resultOf(await run('task_add', { title: '분기 보고서 초안' }));
		expect(made.participantNames).toEqual(['이샘플']);
		expect(made.business).toBe('');
		expect(made.status).toBe('planned');
		expect(made.size).toBe('');
		expect(made.type).toBe('');
		expect(made.content).toBe('분기 보고서 초안');
		expect((made.participantPresentations as { mention: string }[])[0].mention).toBe('@이샘플');
	});

	test('keeps what an update did not name', async () => {
		const made = resultOf(
			await run('task_add', {
				title: '월간 회고 정리',
				size: 'S',
				business: '개발',
				type: '문서',
				startsAt: dayAround(-7),
				endsAt: dayAround(7)
			})
		);

		const changed = resultOf(await run('task_update', { taskHint: '월간 회고 정리', status: 'in_progress' }));
		expect(changed.taskID).toBe(made.taskID);
		expect(changed.status).toBe('in_progress');
		expect(changed.content).toBe('월간 회고 정리');
		expect(changed.size).toBe('S');
		expect(changed.business).toBe('개발');
		expect(changed.type).toBe('문서');
		expect(changed.startDate).toBe(dayAround(-7));
		expect(changed.endDate).toBe(dayAround(7));
	});

	test('clears a type when an empty string is explicit', async () => {
		const made = resultOf(await run('task_add', { title: '명시적 유형 업무', type: '문서' }));
		expect(made.type).toBe('문서');
		const retained = resultOf(await run('task_update', { taskHint: '명시적 유형 업무', size: 'S' }));
		expect(retained.type).toBe('문서');
		const recovered = toolInputRecovered('task_update', { taskHint: '명시적 유형 업무', type: '' });
		const cleared = resultOf(await run('task_update', recovered));
		expect(cleared.type).toBe('');
		const stored = await client.from('task').select('type').eq('id', made.taskID).single<{ type: string | null }>();
		expect(stored.error).toBeNull();
		expect(stored.data?.type).toBeNull();
	});

	test('moves the days of a task it already holds', async () => {
		const made = resultOf(
			await run('task_add', { title: '분기 계획 정리', startsAt: dayAround(-3), endsAt: dayAround(3) })
		);

		const moved = await run('task_update', { taskHint: '분기 계획 정리', endsAt: dayAround(10) });
		expect(moved.status).toBe(200);
		expect(resultOf(moved).taskID).toBe(made.taskID);
		expect(resultOf(moved).endDate).toBe(dayAround(10));
	});

	test('takes a status the record then derives away from', async () => {
		await run('task_add', { title: '이사회 자료 준비', startsAt: dayAround(5), endsAt: dayAround(9) });

		const moved = await run('task_update', {
			taskHint: '이사회 자료 준비',
			status: 'planned',
			startsAt: dayAround(-1)
		});
		expect(moved.status).toBe(200);
		expect(resultOf(moved).status).toBe('in_progress');
	});

	test('names the people a caller named, by part of a name', async () => {
		const made = resultOf(
			await run('task_add', { title: '채용 공고 검토', participantPersonHints: ['예시'] })
		);
		expect(made.participantNames).toEqual(['박예시']);
	});

	test('refuses a label the company never registered, and says what it has', async () => {
		const refused = await run('task_add', { title: '엉뚱한 라벨', business: '마케팅' });
		expect(refused.status).toBe(409);
		expect(refused.body).toMatchObject({ hint: '마케팅', registered: ['영업', '개발'] });
	});

	test('refuses a hint several tasks answer to, and names them with their ids', async () => {
		await run('task_add', { title: '주차 안내 하나' });
		await run('task_add', { title: '주차 안내 둘' });
		const refused = await run('task_update', { taskHint: '주차 안내', status: 'completed' });
		const refusal = refused.body as {
			errorCode: string;
			failureStage: string;
			retryable: boolean;
			safeRetry: boolean;
			candidates: { id: string; label: string }[];
		};
		expect(refused.status).toBe(409);
		expect(refusal.errorCode).toBe('interaction_required');
		expect(refusal.failureStage).toBe('target_resolution');
		expect(refusal.retryable).toBe(true);
		expect(refusal.safeRetry).toBe(true);
		expect(refusal.candidates.map((one) => one.label).sort()).toEqual(['주차 안내 둘', '주차 안내 하나']);
		expect(refusal.candidates.every((one) => one.id !== '')).toBe(true);
	});

	test('offers the nearest people when a name is a character off, and resolves nobody', async () => {
		const refused = await run('task_add', { title: '가까운 이름', participantPersonHints: ['박예시연'] });
		const refusal = refused.body as {
			errorCode: string;
			candidates: { id: string; label: string; email: string; handle: string }[];
		};
		expect(refused.status).toBe(409);
		expect(refusal.errorCode).toBe('interaction_required');
		expect(refusal.candidates.map((one) => one.label)).toContain('박예시');

		// The retry the refusal invites has to work on the value it handed back.
		const offered = refusal.candidates.find((one) => one.label === '박예시');
		expect(offered?.handle).toBe(`@${slug}-example`);
		const named = resultOf(
			await run('task_add', { title: '가까운 이름', participantPersonHints: [offered!.handle] })
		);
		expect(named.participantNames).toEqual(['박예시']);
	});

	test('refuses a name nothing comes close to as a participant, not as a person', async () => {
		const refused = await run('task_add', { title: '없는 사람', participantPersonHints: ['최견본'] });
		expect(refused.status).toBe(409);
		expect((refused.body as { errorCode: string }).errorCode).toBe('task_participant_not_found');
	});

	test('carries a second call within ten minutes into the first rather than adding a copy', async () => {
		const first = resultOf(await run('task_add', { title: '중복될 업무' }));
		const second = resultOf(await run('task_add', { title: '중복될 업무', size: 'L' }));
		expect(second.taskID).toBe(first.taskID);
		expect(second.size).toBe('L');

		const listed = resultOf(await run('task_list', { scope: 'all', weekFrom: -400, weekTo: 400 }));
		const copies = (listed.tasks as { content: string }[]).filter((task) => task.content === '중복될 업무');
		expect(copies.length).toBe(1);
	});

	test('refuses a rule of the record as something to fix, not as a permission', async () => {
		await run('task_add', { title: '아무도 요청하지 않은 일' });
		const refused = await run('task_update', { taskHint: '아무도 요청하지 않은 일', status: 'requested' });
		expect(refused.status).toBe(422);
		expect(String((refused.body as { error: string }).error)).toContain('nobody asked for');
	});
});

function titlesOf(listed: Record<string, unknown>): string[] {
	return (listed.tasks as { content: string }[]).map((task) => task.content);
}

describe('task_list', () => {
	test('answers the caller’s own tasks by default and everyone’s on request', async () => {
		const mine = resultOf(await run('task_list'));
		const everyone = resultOf(await run('task_list', { scope: 'all' }));
		expect(mine.scope).toBe('person');
		expect(everyone.scope).toBe('everyone');
		expect((everyone.count as number) >= (mine.count as number)).toBe(true);
	});

	test('keeps only the weeks asked for', async () => {
		await run('task_add', {
			title: '작년에 끝낸 일',
			status: 'completed',
			startsAt: '2020-01-06',
			endsAt: '2020-01-10'
		});
		const fixedWeek = resultOf(await run('task_list', { scope: 'all', weekFrom: 0, weekTo: 0 }));
		expect(titlesOf(fixedWeek)).not.toContain('작년에 끝낸 일');

		const wide = resultOf(await run('task_list', { scope: 'all', weekFrom: -400, weekTo: 400 }));
		expect(titlesOf(wide)).toContain('작년에 끝낸 일');
	});

	test('keeps only the status asked for, and stops at the limit', async () => {
		const running = resultOf(await run('task_list', { scope: 'all', status: 'in_progress' }));
		expect((running.tasks as { status: string }[]).every((task) => task.status === 'in_progress')).toBe(true);

		const capped = resultOf(await run('task_list', { scope: 'all', limit: 1 }));
		expect(capped.count).toBe(1);
	});

	test('answers this week when no week was asked for', async () => {
		const asked = resultOf(await run('task_list', { scope: 'all' }));
		expect(titlesOf(asked)).not.toContain('작년에 끝낸 일');
	});

	test('rolls planned work that has not started forward into the week being read', async () => {
		await run('task_add', { title: '지난주에 잡아둔 계획', startsAt: dayAround(-21), endsAt: dayAround(-14) });
		const thisWeek = resultOf(await run('task_list', { scope: 'all' }));
		expect((thisWeek.tasks as { content: string }[]).map((task) => task.content)).toContain(
			'지난주에 잡아둔 계획'
		);
	});

	test('matches a query against more than the title, ignoring case and spacing', async () => {
		const byBusiness = resultOf(await run('task_list', { scope: 'all', weekFrom: -400, weekTo: 400, query: '개 발' }));
		const businesses = (byBusiness.tasks as { business: string }[]).map((task) => task.business);
		expect(businesses.length > 0).toBe(true);
		expect(businesses.every((business) => business === '개발')).toBe(true);
	});

	test('answers every week there is when asked, whatever the week range says', async () => {
		const everything = resultOf(await run('task_list', { scope: 'all', everyWeek: true, weekFrom: 0, weekTo: 0 }));
		expect(titlesOf(everything)).toContain('작년에 끝낸 일');
	});

	test('counts every unfinished task before applying the result limit', async () => {
		const prefix = `${slug} preflight`;
		await run('task_add', {
			title: `${prefix} 오래된 미완료 업무`,
			startsAt: '2020-01-06',
			endsAt: '2020-01-10'
		});
		await run('task_add', {
			title: `${prefix} 미래 예정 업무`,
			startsAt: dayAround(30),
			endsAt: dayAround(31)
		});
		await run('task_add', { title: `${prefix} 진행 중 업무`, status: 'in_progress' });
		await run('task_add', { title: `${prefix} 요청된 업무`, participantPersonHints: ['박예시'] });
		const paused = resultOf(await run('task_add', { title: `${prefix} 멈춘 업무` }));
		await run('task_update', { taskHint: paused.taskID, status: 'paused' });
		await run('task_add', { title: `${prefix} 완료된 업무`, status: 'completed' });

		const limited = resultOf(await run('task_list', { query: slug, scope: 'all', everyWeek: true, limit: 1 }));
		expect(limited.count).toBe(1);
		expect(limited.unfinishedCount).toBe(5);
	});

	test('reads a page at a time, each task once, until no cursor is left', async () => {
		const prefix = `${slug} pages`;
		for (const order of ['하나', '둘', '셋', '넷', '다섯']) await run('task_add', { title: `${prefix} ${order}` });
		const whole = resultOf(await run('task_list', { query: prefix, everyWeek: true, limit: 100 }));
		expect(whole.totalCount).toBe(5);
		expect('nextCursor' in whole).toBe(false);

		const pages: Record<string, unknown>[] = [];
		let cursor: unknown;
		do {
			const page = resultOf(await run('task_list', { query: prefix, everyWeek: true, limit: 2, ...(cursor ? { cursor } : {}) }));
			pages.push(page);
			cursor = page.nextCursor;
		} while (cursor);

		expect(pages.map((page) => page.count)).toEqual([2, 2, 1]);
		expect(pages.every((page) => page.totalCount === 5 && page.unfinishedCount === 5)).toBe(true);
		expect(pages.flatMap((page) => (page.tasks as { taskID: string }[]).map((task) => task.taskID)))
			.toEqual((whole.tasks as { taskID: string }[]).map((task) => task.taskID));
	});

	test('holds fifty tasks to a page unless asked for fewer', async () => {
		const prefix = `${slug} default page`;
		for (let index = 0; index < 51; index += 1) await run('task_add', { title: `${prefix} ${index}` });
		const first = resultOf(await run('task_list', { query: prefix, everyWeek: true }));
		expect(first.count).toBe(50);
		expect(first.totalCount).toBe(51);
		expect(typeof first.nextCursor).toBe('string');
	}, networkHookTimeout);

	test('refuses a cursor no result gave', async () => {
		for (const cursor of ['not-a-cursor', btoa('{"id":"x"}'), btoa('[1,2]')]) {
			const refusal = await run('task_list', { cursor });
			expect(refusal.status).toBe(400);
			expect((refusal.body as { error: string }).error).toContain('cursor');
		}
	});

	test('names the labels this company registered, with the colours it painted them', async () => {
		const listed = resultOf(await run('task_list', { scope: 'all' }));
		const labels = listed.registeredLabels as { businesses: { name: string }[]; etcBusinessColor?: string };
		expect(labels.businesses.map((label) => label.name)).toContain('개발');
	});
});

describe('an event written through the record', () => {
	test('is read back within the week it falls in', async () => {
		const made = resultOf(
			await run('event_add', {
				title: '주간 회의',
				startsAt: `${companyDay}T10:00:00+09:00`,
				endsAt: `${companyDay}T11:00:00+09:00`,
				location: '회의실'
			})
		);
		expect(made.location).toBe('회의실');
		expect((made.participants as { name: string }[]).map((one) => one.name)).toEqual(['이샘플']);
		expect(made.updatedAt).not.toBe('');

		const listed = resultOf(await run('event_list', { weekFrom: 0, weekTo: 0 }));
		expect((listed.events as { title: string }[]).map((event) => event.title)).toContain('주간 회의');
	});

	test('keeps a reminder named in minutes, and gives it up when told none', async () => {
		const made = resultOf(
			await run('event_add', {
				title: '알림 있는 회의',
				startsAt: '2026-08-28T10:00:00+09:00',
				endsAt: '2026-08-28T11:00:00+09:00',
				notifyMinutesBefore: 30
			})
		);
		expect(made.notifyMinutesBefore).toBe(30);

		const moved = resultOf(await run('event_update', { eventHint: made.eventID, notifyMinutesBefore: 60 }));
		expect(moved.notifyMinutesBefore).toBe(60);

		const untouched = resultOf(await run('event_update', { eventHint: made.eventID, title: '알림 있는 회의' }));
		expect(untouched.notifyMinutesBefore).toBe(60);

		const cleared = resultOf(await run('event_update', { eventHint: made.eventID, notifyMinutesBefore: 0 }));
		expect(cleared.notifyMinutesBefore).toBeUndefined();
	});

	test('leaves an event everyone attends with no attendee list', async () => {
		const made = resultOf(
			await run('event_add', {
				title: '전사 공지',
				startsAt: `${companyDay}T14:00:00+09:00`,
				endsAt: `${companyDay}T15:00:00+09:00`,
				everyoneAttends: true
			})
		);
		expect(made.participants).toEqual([]);
	});

	test('says whether it is open to the whole company, and keeps a personal event personal when it changes', async () => {
		const open = resultOf(
			await run('event_add', {
				title: '전사 범위 확인',
				startsAt: `${companyDay}T14:00:00+09:00`,
				endsAt: `${companyDay}T15:00:00+09:00`,
				everyoneAttends: true
			})
		);
		expect(open.isOpenToCompany).toBe(true);
		expect(open.participants).toEqual([]);

		const nobodyNamed = resultOf(
			await run('event_add', {
				title: '아무도 적지 않은 범위 확인',
				startsAt: `${companyDay}T14:00:00+09:00`,
				endsAt: `${companyDay}T15:00:00+09:00`,
				participantPersonHints: []
			})
		);
		expect(nobodyNamed.isOpenToCompany).toBe(true);

		const own = resultOf(
			await run('event_add', {
				title: '내 범위 확인',
				startsAt: `${companyDay}T16:00:00+09:00`,
				endsAt: `${companyDay}T17:00:00+09:00`
			})
		);
		expect(own.isOpenToCompany).toBeUndefined();

		const noted = resultOf(await run('event_update', { eventHint: own.eventID, note: '메모' }));
		expect(noted.isOpenToCompany).toBeUndefined();
		expect((noted.participants as { name: string }[]).map((one) => one.name)).toEqual(['이샘플']);
	});

	test('stays personal when the only person on it is deleted', async () => {
		const leaverID = await addMember(client, companyID, `${slug}-leaver@example.test`);
		await client.from('member').update({ name: '최견본' }).eq('id', leaverID);
		const made = resultOf(
			await run('event_add', {
				title: '떠난 사람의 일정',
				startsAt: `${companyDay}T11:00:00+09:00`,
				endsAt: `${companyDay}T12:00:00+09:00`,
				participantPersonHints: ['최견본']
			})
		);
		expect((made.participants as { name: string }[]).map((one) => one.name)).toEqual(['최견본']);

		const deleted = await client.from('member').delete().eq('id', leaverID);
		expect(deleted.error).toBeNull();

		const onSampleSchedule = resultOf(
			await run('event_list', { query: '떠난 사람의 일정', personHints: ['이샘플'] })
		);
		expect(onSampleSchedule.events).toEqual([]);

		const listed = resultOf(await run('event_list', { query: '떠난 사람의 일정', scope: 'all' }));
		const [event] = listed.events as { isOpenToCompany?: true; participants: unknown[] }[];
		expect(event.participants).toEqual([]);
		expect(event.isOpenToCompany).toBeUndefined();
	});

	test('is on the schedule of a person it is open to, but not of one it is only asked of others', async () => {
		await run('event_add', {
			title: '전사 일정표 확인',
			startsAt: `${companyDay}T09:00:00+09:00`,
			endsAt: `${companyDay}T09:30:00+09:00`,
			everyoneAttends: true
		});
		await run('event_add', {
			title: '박예시만 있는 일정표 확인',
			startsAt: `${companyDay}T09:00:00+09:00`,
			endsAt: `${companyDay}T09:30:00+09:00`,
			participantPersonHints: ['박예시']
		});
		await run('event_add', {
			title: '내 일정표 확인',
			startsAt: `${companyDay}T09:00:00+09:00`,
			endsAt: `${companyDay}T09:30:00+09:00`
		});

		const mine = resultOf(await run('event_list', { query: '일정표 확인', personHints: ['이샘플'] }));
		expect((mine.events as { title: string }[]).map((event) => event.title).sort()).toEqual([
			'내 일정표 확인',
			'전사 일정표 확인'
		]);

		const defaultSchedule = resultOf(await run('event_list', { query: '일정표 확인' }));
		const eventIDs = (events: unknown) => (events as { eventID: string }[]).map(event => event.eventID).sort();
		expect(eventIDs(defaultSchedule.events)).toEqual(eventIDs(mine.events));

		const emptyHints = resultOf(await run('event_list', { query: '일정표 확인', personHints: [] }));
		expect(eventIDs(emptyHints.events)).toEqual(eventIDs(mine.events));

		const everyone = resultOf(await run('event_list', { query: '일정표 확인', scope: 'all' }));
		expect((everyone.events as unknown[]).length).toBe(3);
	});

	test('refuses an unresolved calendar person and contradictory scope', async () => {
		const unresolved = await run('event_list', { personHints: ['missing@example.com'] });
		expect(unresolved.status).toBe(409);
		expect(unresolved.body).toMatchObject({ errorCode: 'person_not_found' });
		const contradicted = await run('event_list', { personHints: ['박예시'], scope: 'all' });
		expect(contradicted.status).toBe(400);
		expect(contradicted.body).toMatchObject({ errorCode: 'whose_records_contradicted' });
	});

	test('answers the hours where the company is, not in UTC', async () => {
		const made = resultOf(
			await run('event_add', {
				title: '자리 표기 확인',
				startsAt: `${companyDay}T14:00:00+09:00`,
				endsAt: `${companyDay}T15:30:00+09:00`
			})
		);
		expect(made.startsAt).toBe(`${companyDay}T14:00:00+09:00`);
		expect(made.endsAt).toBe(`${companyDay}T15:30:00+09:00`);
	});

	test('covers the whole of the company days a whole-day event names', async () => {
		const made = resultOf(
			await run('event_add', {
				title: '종일 워크숍',
				startsAt: '2026-08-24',
				endsAt: '2026-08-25',
				isWholeDay: true
			})
		);
		expect(made.isWholeDay).toBe(true);
		expect(made.startsAt).toBe('2026-08-24T00:00:00+09:00');
		expect(made.endsAt).toBe('2026-08-26T00:00:00+09:00');

		const listed = resultOf(await run('event_list', { startsAt: '2026-08-24', endsAt: '2026-08-25' }));
		expect((listed.events as { title: string }[]).map((event) => event.title)).toContain('종일 워크숍');
	});

	test('stands an event asked of somebody else at requested', async () => {
		const made = resultOf(
			await run('event_add', {
				title: '남에게 부탁한 일정',
				startsAt: `${companyDay}T16:00:00+09:00`,
				endsAt: `${companyDay}T16:30:00+09:00`,
				participantPersonHints: ['박예시']
			})
		);
		const listed = resultOf(await run('event_list', { query: '남에게 부탁한', scope: 'all' }));
		expect((listed.events as unknown[]).length).toBe(1);
		expect((made.participants as { name: string }[]).map((one) => one.name)).toEqual(['박예시']);
	});

	test('refuses a second copy of one event, and names the one it already holds', async () => {
		const first = resultOf(
			await run('event_add', {
				title: '한 번만 있어야 할 회의',
				startsAt: `${companyDay}T18:00:00+09:00`,
				endsAt: `${companyDay}T19:00:00+09:00`
			})
		);
		const refused = await run('event_add', {
			title: '한 번만 있어야 할 회의',
			startsAt: `${companyDay}T18:00:00+09:00`,
			endsAt: `${companyDay}T19:00:00+09:00`
		});
		const refusal = refused.body as {
			errorCode: string;
			retryable: boolean;
			safeRetry: boolean;
			eventID: string;
		};
		expect(refused.status).toBe(409);
		expect(refusal.errorCode).toBe('calendar_event_duplicate');
		expect(refusal.retryable).toBe(false);
		expect(refusal.safeRetry).toBe(false);
		expect(refusal.eventID).toBe(first.eventID as string);
	});

	test('keeps what an update did not name', async () => {
		const changed = resultOf(await run('event_update', { eventHint: '주간 회의', title: '주간 회의 (연장)' }));
		expect(changed.location).toBe('회의실');
		expect(changed.startsAt).not.toBe('');
	});

	test('lets only the first of two updates from one base land', async () => {
		const base = resultOf(
			await run('event_add', {
				title: '분기 리뷰',
				startsAt: `${dayAround(1)}T10:00:00+09:00`,
				endsAt: `${dayAround(1)}T11:00:00+09:00`
			})
		);
		const readVersion = base.updatedAt as string;

		const first = resultOf(
			await run('event_update', {
				eventHint: '분기 리뷰',
				expectedUpdatedAt: readVersion,
				location: '회의실 A'
			})
		);
		expect(first.location).toBe('회의실 A');
		expect(first.updatedAt).not.toBe(readVersion);

		const second = await run('event_update', {
			eventHint: '분기 리뷰',
			expectedUpdatedAt: readVersion,
			location: '회의실 B'
		});
		expect(second.status).toBe(409);
		expect(second.body).toEqual({
			error: 'this event changed since the version named here was read',
			errorCode: 'calendar_event_version_conflict',
			failureStage: 'resolution',
			retryable: true,
			safeRetry: false,
			updatedAt: first.updatedAt
		});

		const held = resultOf(await run('event_update', { eventHint: '분기 리뷰', note: '' }));
		expect(held.location).toBe('회의실 A');
	});

	test('refuses a delete that names a version the event has moved past', async () => {
		const refused = await run('event_delete', {
			eventHint: '분기 리뷰',
			expectedUpdatedAt: '2020-01-01T00:00:00.000Z'
		});
		expect(refused.status).toBe(409);
		expect((refused.body as { errorCode: string }).errorCode).toBe('calendar_event_version_conflict');

		const still = resultOf(await run('event_list', { query: '분기 리뷰' }));
		expect((still.events as { title: string }[]).map((event) => event.title)).toEqual(['분기 리뷰']);
	});

	test('answers what is coming when no window was asked for', async () => {
		const upcoming = resultOf(await run('event_list'));
		const titles = (upcoming.events as { title: string }[]).map((event) => event.title);
		expect(titles).toContain('주간 회의 (연장)');
	});

	test('a task keeps the note it was added with until an update replaces or clears it', async () => {
		const made = resultOf(await run('task_add', { title: '세부 내용이 있는 업무', note: '배경\n- 조건 하나' }));
		const taskHint = made.taskID as string;
		expect(resultOf(await run('task_get', { taskHint })).note).toBe('배경\n- 조건 하나');

		await run('task_update', { taskHint, size: 'S' });
		expect(resultOf(await run('task_get', { taskHint })).note).toBe('배경\n- 조건 하나');

		await run('task_update', { taskHint, note: '바뀐 조건' });
		expect(resultOf(await run('task_get', { taskHint })).note).toBe('바뀐 조건');

		await run('task_update', { taskHint, note: '' });
		expect(resultOf(await run('task_get', { taskHint })).note).toBeUndefined();
	});

	test('a list of tasks leaves each note out, and one task read whole carries it', async () => {
		const made = resultOf(await run('task_add', { title: '목록에서는 제목만 보이는 업무', note: '목록에는 싣지 않는 글' }));
		const listed = resultOf(await run('task_list', { query: '목록에서는 제목만 보이는 업무' }));
		const [entry] = listed.tasks as Record<string, unknown>[];
		expect(entry.taskID).toBe(made.taskID);
		expect(entry.note).toBeUndefined();
		expect(made.note).toBeUndefined();

		const whole = resultOf(await run('task_get', { taskHint: made.taskID as string }));
		expect(whole.content).toBe('목록에서는 제목만 보이는 업무');
		expect(whole.note).toBe('목록에는 싣지 않는 글');
	});

	test('a task relationship names the task above it and the tasks below it', async () => {
		const parent = resultOf(await run('task_add', { title: '관계를 읽는 부모 업무' }));
		const child = resultOf(await run('task_add', { title: '관계를 읽는 자녀 업무', parentTaskHint: parent.taskID }));

		const asParent = resultOf(await run('task_relationship_get', { taskHint: parent.taskID as string }));
		expect(asParent.parent).toBeUndefined();
		expect((asParent.children as { taskID: string }[]).map((task) => task.taskID)).toEqual([String(child.taskID)]);

		const asChild = resultOf(await run('task_relationship_get', { taskHint: child.taskID as string }));
		expect((asChild.parent as { taskID: string }).taskID).toBe(String(parent.taskID));
		expect(asChild.children).toEqual([]);
	});

	test('matches a query against the note and the place, whatever the case', async () => {
		const byPlace = resultOf(await run('event_list', { query: '회의실' }));
		expect((byPlace.events as { title: string }[]).map((event) => event.title)).toContain(
			'주간 회의 (연장)'
		);
	});

	test('fills the other end of a window given only one', async () => {
		const fromOnly = resultOf(await run('event_list', { startsAt: `${companyDay}T00:00:00+09:00` }));
		expect((fromOnly.events as unknown[]).length > 0).toBe(true);
	});

	test('refuses an event that ends before it starts', async () => {
		const refused = await run('event_add', {
			title: '거꾸로',
			startsAt: `${companyDay}T17:00:00+09:00`,
			endsAt: `${companyDay}T16:00:00+09:00`
		});
		expect(refused.status).toBe(400);
	});
});

describe('event_list read a page at a time', () => {
	test('walks every entry in the window once, and says when no page is left', async () => {
		const days = ['2027-03-02', '2027-03-03', '2027-03-04'];
		for (const day of days) {
			resultOf(await run('event_add', { title: `페이지 일정 ${day}`, startsAt: `${day}T10:00:00+09:00`, endsAt: `${day}T11:00:00+09:00` }));
		}
		const window = { startsAt: '2027-03-01T00:00:00+09:00', endsAt: '2027-03-05T00:00:00+09:00' };

		const first = resultOf(await run('event_list', { ...window, limit: 2 }));
		const second = resultOf(await run('event_list', { ...window, limit: 2, cursor: first.nextCursor }));
		const titles = [first, second].flatMap((page) => (page.events as { title: string }[]).map((event) => event.title));

		expect(first.totalCount).toBe(3);
		expect(titles).toEqual(days.map((day) => `페이지 일정 ${day}`));
		expect(second.nextCursor).toBeUndefined();
	});

	test('refuses a cursor no result gave', async () => {
		const refused = await run('event_list', { cursor: 'not-a-cursor' });
		expect(refused.status).toBe(400);
	});
});

describe('looking at what a delete would touch', () => {
	test('names the event the delete then deletes, and writes nothing', async () => {
		const made = resultOf(
			await run('event_add', {
				title: '미리 볼 일정',
				startsAt: `${companyDay}T20:00:00+09:00`,
				endsAt: `${companyDay}T21:00:00+09:00`
			})
		);

		const previewed = await previewOf('event_delete', { eventHint: '미리 볼 일정' });
		expect(previewed.status).toBe(200);
		const target = (
			previewed.body as { target: { inputField: string; id: string; title: string; startsAt: string } }
		).target;
		expect(target.id).toBe(made.eventID as string);
		expect(target.title).toBe('미리 볼 일정');
		expect(target.inputField).toBe('eventHint');
		expect(target.startsAt).toBe(`${companyDay}T20:00:00+09:00`);

		const stillThere = resultOf(await run('event_list', { query: '미리 볼 일정' }));
		expect((stillThere.events as unknown[]).length).toBe(1);

		const gone = resultOf(await run('event_delete', { eventHint: target.id }));
		expect(gone.eventID).toBe(target.id);
	});

	test('answers a hint several tasks hold with the candidates the call would answer with', async () => {
		await run('task_add', { title: '미리보기 후보 하나' });
		await run('task_add', { title: '미리보기 후보 둘' });

		const previewed = await previewOf('task_delete', { taskHint: '미리보기 후보' });
		const invoked = await run('task_delete', { taskHint: '미리보기 후보' });

		expect(previewed.status).toBe(409);
		expect(previewed.body).toEqual(invoked.body);
	});

	test('answers no target for a destructive tool with nothing to resolve ahead', async () => {
		const previewed = await previewOf('leave_delete', { leaveHint: 'anything' });
		expect(previewed.status).toBe(200);
		expect((previewed.body as { target: unknown }).target).toBeNull();
	});
});

describe('deleting', () => {
	test('takes away a task the caller stands alone on', async () => {
		const gone = resultOf(await run('task_delete', { taskHint: '분기 보고서 초안' }));
		expect(gone.deleted).toBe(true);
		const left = resultOf(await run('task_list', { scope: 'all' }));
		expect((left.tasks as { content: string }[]).map((task) => task.content)).not.toContain('분기 보고서 초안');
	});

	test('refuses to take away a task that is somebody else’s', async () => {
		const { data: task } = await client
			.from('task')
			.insert({ company_id: companyID, title: '남이 맡은 정리' })
			.select('id')
			.single();
		await client.from('task_participant').insert({ task_id: task!.id, member_id: exampleID });
		const refused = await run('task_delete', { taskHint: '남이 맡은 정리' });
		expect(refused.status).toBe(403);
	});

	test('takes away work the caller asked of somebody else', async () => {
		const gone = resultOf(await run('task_delete', { taskHint: '채용 공고 검토' }));
		expect(gone.deleted).toBe(true);
	});

	test('takes an event away too', async () => {
		const gone = resultOf(await run('event_delete', { eventHint: '전사 공지' }));
		expect(gone.deleted).toBe(true);
	});

	test('says on each task whether the delete the record allows would go through', async () => {
		await run('task_add', { title: '혼자 맡은 정리' });
		await run('task_add', { title: '둘이 맡은 정리', participantPersonHints: ['이샘플', '박예시'] });
		const listed = resultOf(await run('task_list', { scope: 'all', query: '맡은 정리' }));
		const canDeleteOf = (content: string) =>
			(listed.tasks as { content: string; canDelete: boolean }[]).find((task) => task.content === content)?.canDelete;

		expect(canDeleteOf('남이 맡은 정리')).toBe(false);
		const refused = await run('task_delete', { taskHint: '남이 맡은 정리' });
		expect(refused.status).toBe(403);

		expect(canDeleteOf('혼자 맡은 정리')).toBe(true);
		const gone = resultOf(await run('task_delete', { taskHint: '혼자 맡은 정리' }));
		expect(gone.deleted).toBe(true);

		expect(canDeleteOf('둘이 맡은 정리')).toBe(true);
		const sharedGone = resultOf(await run('task_delete', { taskHint: '둘이 맡은 정리' }));
		expect(sharedGone.deleted).toBe(true);
	});

	test('says on each task whether a change to it would go through', async () => {
		await run('task_add', { title: '함께 맡은 점검', participantPersonHints: ['이샘플', '박예시'] });
		const listed = resultOf(await run('task_list', { scope: 'all', everyWeek: true, query: '맡은' }));
		const canUpdateOf = (content: string) =>
			(listed.tasks as { content: string; canUpdate: boolean }[])
				.find((task) => task.content === content)?.canUpdate;

		expect(canUpdateOf('남이 맡은 정리')).toBe(false);
		const refused = await run('task_update', { taskHint: '남이 맡은 정리', title: '남의 일을 고침' });
		expect(refused.status).toBe(403);

		expect(canUpdateOf('함께 맡은 점검')).toBe(true);
		const changed = resultOf(await run('task_update', { taskHint: '함께 맡은 점검', participantPersonHints: ['이샘플'] }));
		expect(changed.participantIDs).toEqual([sampleID]);
	});

	test('refuses to delete something it cannot find', async () => {
		const refused = await run('task_delete', { taskHint: '없는 업무' });
		expect(refused.status).toBe(409);
	});
});

describe('what the board reads a task by', () => {
	test('is its parent and when it was made', async () => {
		const parent = resultOf(await run('task_add', { title: '묶음이 되는 일' }));
		await run('task_add', { title: '묶음에 딸린 일', parentTaskHint: parent.taskID as string });

		const listed = resultOf(await run('task_list', { scope: 'all', everyWeek: true }));
		const child = (listed.tasks as Record<string, string>[]).find((task) => task.content === '묶음에 딸린 일');
		expect(child?.parentTaskID).toBe(parent.taskID as string);
		expect(Number.isNaN(Date.parse(child?.createdAt ?? ''))).toBe(false);
	});

	test('is also who asked, on the work that was asked of somebody', async () => {
		await run('task_add', { title: '박예시에게 부탁한 일', participantPersonHints: ['박예시'] });

		const listed = resultOf(await run('task_list', { scope: 'all', everyWeek: true }));
		const asked = (listed.tasks as Record<string, string>[]).find((task) => task.content === '박예시에게 부탁한 일');
		expect(asked?.requesterID).toBe(sampleID);
		expect(asked?.requesterName).toBe('이샘플');
	});
});

async function parentAsTheBoardReadsIt(parentID: string): Promise<{ status: string; endDate: string; percent: number }> {
	const listed = resultOf(await run('task_list', { scope: 'all', everyWeek: true }));
	const tasks = (listed.tasks as RecordTask[]).map(taskOf);
	const parent = tasks.find((task) => task.id === parentID);
	return {
		status: parent?.status ?? '',
		endDate: parent?.endDate ?? '',
		percent: buildTaskChildProgress(parentID, tasks)?.percent ?? 0
	};
}

describe('a parent follows its children', () => {
	test('completes when the last child does, and reopens when one comes back', async () => {
		const parent = resultOf(
			await run('task_add', { title: '자녀를 따라가는 상위', status: 'in_progress', startsAt: dayAround(-3), endsAt: dayAround(5) })
		);
		const first = resultOf(
			await run('task_add', {
				title: '먼저 끝나는 자녀',
				status: 'in_progress',
				parentTaskHint: parent.taskID as string,
				startsAt: dayAround(-3),
				endsAt: dayAround(5)
			})
		);
		const second = resultOf(
			await run('task_add', {
				title: '나중에 끝나는 자녀',
				status: 'in_progress',
				parentTaskHint: parent.taskID as string,
				startsAt: dayAround(-3),
				endsAt: dayAround(7)
			})
		);

		await run('task_update', { taskHint: first.taskID as string, status: 'completed' });
		expect(await parentAsTheBoardReadsIt(parent.taskID as string)).toMatchObject({ status: 'in_progress', percent: 50 });

		await run('task_update', { taskHint: second.taskID as string, status: 'completed' });
		expect(await parentAsTheBoardReadsIt(parent.taskID as string)).toMatchObject({ status: 'completed', percent: 100 });

		await run('task_update', { taskHint: second.taskID as string, status: 'in_progress' });
		expect(await parentAsTheBoardReadsIt(parent.taskID as string)).toMatchObject({
			status: 'in_progress',
			percent: 50,
			endDate: companyDay
		});
	});
});

describe('a task added with its parts', () => {
	const childrenOf = (task: Record<string, unknown>) => task.children as Record<string, unknown>[];

	test('puts each part under it in order, with what they share', async () => {
		const added = resultOf(await run('task_add', {
			title: '박람회 준비',
			childTitles: ['부스 신청', '안내문 인쇄', '숙소 예약'],
			status: 'completed',
			business: '영업',
			type: '문서',
			size: 'L',
			endsAt: companyDay
		}));

		expect(childrenOf(added).map((child) => child.content)).toEqual(['부스 신청', '안내문 인쇄', '숙소 예약']);
		for (const child of childrenOf(added)) {
			expect(child).toMatchObject({ parentTaskID: added.taskID, status: 'completed', business: '영업', type: '문서', endDate: companyDay });
		}
		const relationship = resultOf(await run('task_relationship_get', { taskHint: added.taskID as string }));
		expect(childrenOf(relationship).map((child) => child.content)).toEqual(['부스 신청', '안내문 인쇄', '숙소 예약']);
	});

	test('has the size of each part decided by its own title', async () => {
		const drafts: TaskLabelDraft[] = [];
		const added = resultOf(await runDecidingLabels(
			'task_add',
			{ title: '위키 정리', childTitles: ['목차 새로 쓰기'], business: '개발', type: '문서', size: 'L' },
			{ business: '영업', type: '', size: 'S' },
			drafts
		));

		expect(drafts.map((draft) => draft.title)).toEqual(['목차 새로 쓰기']);
		expect(childrenOf(added)[0]).toMatchObject({ business: '개발', type: '문서', size: 'S' });
	});

	test('goes to the same people as the whole', async () => {
		const added = resultOf(await run('task_add', { title: '부탁한 묶음', childTitles: ['부탁한 조각'], participantPersonHints: ['박예시'] }));
		expect(childrenOf(added)[0]).toMatchObject({ status: 'requested', participantIDs: [exampleID], requesterID: sampleID });
	});

	test('is the same family when sent again, and keeps a part of the same name under another', async () => {
		const family = { title: '첫 묶음', childTitles: ['이름이 같은 조각'] };
		const first = resultOf(await run('task_add', family));
		const again = resultOf(await run('task_add', family));
		const other = resultOf(await run('task_add', { ...family, title: '둘째 묶음' }));

		expect(again.taskID).toBe(first.taskID as string);
		expect(childrenOf(again)[0].taskID).toBe(childrenOf(first)[0].taskID as string);
		expect(childrenOf(other)[0]).toMatchObject({ parentTaskID: other.taskID });
		expect(childrenOf(other)[0].taskID).not.toBe(childrenOf(first)[0].taskID as string);
	});

	test('is not added when a part has no title', async () => {
		const refused = await run('task_add', { title: '조각 하나가 빈 묶음', childTitles: ['있는 조각', ' '] });
		expect(refused.status).toBe(400);
		const listed = resultOf(await run('task_list', { everyWeek: true, query: '조각 하나가 빈 묶음' }));
		expect(listed.count).toBe(0);
	});
});

describe('a task put under another', () => {
	test('goes under the one named, and comes back out when none is', async () => {
		const parent = resultOf(await run('task_add', { title: '상위가 되는 일' }));
		const child = resultOf(await run('task_add', { title: '상위를 갖는 일' }));

		const under = resultOf(await run('task_update', {
			taskHint: child.taskID as string,
			parentTaskHint: parent.taskID as string
		}));
		expect(under.parentTaskID).toBe(parent.taskID as string);

		const alone = resultOf(await run('task_update', { taskHint: child.taskID as string, parentTaskHint: '' }));
		expect(alone.parentTaskID).toBe('');
	});

	test('completes the work under it only when asked to', async () => {
		const statusesOf = async (ids: string[]) => {
			const { data, error } = await client.from('task').select('id, status').in('id', ids).returns<{ id: string; status: string }[]>();
			if (error) throw new Error(error.message);
			return Object.fromEntries((data ?? []).map((row) => [row.id, row.status]));
		};
		const addFamily = async (name: string) => {
			const parent = resultOf(await run('task_add', { title: `${name} 상위` })).taskID as string;
			const child = resultOf(await run('task_add', { title: `${name} 하위`, parentTaskHint: parent })).taskID as string;
			return { parent, child };
		};

		const alone = await addFamily('혼자 끝나는 일');
		await run('task_update', { taskHint: alone.parent, status: 'completed' });
		expect(await statusesOf([alone.parent, alone.child])).toEqual({ [alone.parent]: 'completed', [alone.child]: 'planned' });

		const together = await addFamily('함께 끝나는 일');
		await run('task_update', { taskHint: together.parent, status: 'completed', completeChildren: true });
		expect(await statusesOf([together.parent, together.child])).toEqual({ [together.parent]: 'completed', [together.child]: 'completed' });

		const unfinished = await addFamily('끝나지 않는 일');
		const refused = await run('task_update', { taskHint: unfinished.parent, status: 'in_progress', completeChildren: true });
		expect(refused.status).toBe(422);
		expect(await statusesOf([unfinished.child])).toEqual({ [unfinished.child]: 'planned' });
	});

	test('changes nothing else about the task it moves', async () => {
		const parent = resultOf(await run('task_add', { title: '아무것도 바꾸지 않을 상위' }));
		const child = resultOf(
			await run('task_add', { title: '그대로 남을 일', size: 'L', business: '개발', endsAt: dayAround(3) })
		);

		const moved = resultOf(await run('task_update', {
			taskHint: child.taskID as string,
			parentTaskHint: parent.taskID as string
		}));
		expect(moved).toMatchObject({ content: '그대로 남을 일', size: 'L', business: '개발' });
		expect(moved.endDate).toBe(child.endDate as string);
	});

	test('takes several at once, or none of them when one cannot go', async () => {
		const parent = resultOf(await run('task_add', { title: '여럿을 받는 일' }));
		const first = resultOf(await run('task_add', { title: '함께 들어갈 일 하나' }));
		const second = resultOf(await run('task_add', { title: '함께 들어갈 일 둘' }));

		const grouped = resultOf(await run('task_update', {
			taskHint: parent.taskID as string,
			childTaskHints: [first.taskID as string, second.taskID as string]
		}));
		expect(grouped.taskID).toBe(parent.taskID as string);

		const listed = resultOf(await run('task_list', { scope: 'all', everyWeek: true }));
		const parents = (listed.tasks as Record<string, string>[])
			.filter((task) => [first.taskID, second.taskID].includes(task.taskID))
			.map((task) => task.parentTaskID);
		expect(parents).toEqual([parent.taskID as string, parent.taskID as string]);

		const refused = await run('task_update', {
			taskHint: parent.taskID as string,
			childTaskHints: [first.taskID as string]
		});
		expect(refused.status).toBe(422);
	});

	test('takes its children as it is added, or is not added when one cannot go', async () => {
		const first = resultOf(await run('task_add', { title: '새 상위 밑으로 갈 일 하나' }));
		const second = resultOf(await run('task_add', { title: '새 상위 밑으로 갈 일 둘' }));

		const added = resultOf(await run('task_add', {
			title: '처음부터 하위를 갖는 일',
			childTaskHints: [first.taskID as string, second.taskID as string]
		}));
		const listed = resultOf(await run('task_list', { scope: 'all', everyWeek: true }));
		const parents = (listed.tasks as Record<string, string>[])
			.filter((task) => [first.taskID, second.taskID].includes(task.taskID))
			.map((task) => task.parentTaskID);
		expect(parents).toEqual([added.taskID as string, added.taskID as string]);

		const refused = await run('task_add', {
			title: '하위를 받지 못해 남지 않을 일',
			childTaskHints: [first.taskID as string]
		});
		expect(refused.status).toBe(422);
		const afterRefusal = resultOf(await run('task_list', { scope: 'all', everyWeek: true, query: '하위를 받지 못해 남지 않을 일' }));
		expect(afterRefusal.tasks).toEqual([]);
	});
});

describe('a date taken off a task', () => {
	test('is cleared by an empty string rather than left where it was', async () => {
		const made = resultOf(await run('task_add', { title: '기한을 지울 일', endsAt: dayAround(4) }));
		expect(made.endDate).toBe(dayAround(4));

		const cleared = resultOf(await run('task_update', { taskHint: made.taskID as string, endsAt: '' }));
		expect(cleared.endDate).toBe('');
	});
});

describe('task_vocabulary_set', () => {
	beforeAll(async () => {
		await client.from('member').update({ is_admin: true, status: 'active' }).eq('id', sampleID);
	});

	afterAll(async () => {
		await client.from('member').update({ is_admin: false, status: 'pending' }).eq('id', sampleID);
	});

	test('writes the labels the company files work under and reads them back', async () => {
		const written = resultOf(await run('task_vocabulary_set', {
			businesses: [{ name: '영업' }, { name: '개발', color: '#2563eb' }, { name: '지원' }],
			types: [{ name: '문서' }],
			etcBusinessColor: '#94a3b8'
		}));
		expect((written.businesses as { name: string }[]).map((label) => label.name)).toEqual(['영업', '개발', '지원']);
		expect(written.etcBusinessColor).toBe('#94a3b8');

		const listed = resultOf(await run('task_list', { scope: 'all' }));
		const labels = listed.registeredLabels as { businesses: { name: string; color?: string }[]; etcBusinessColor?: string };
		expect(labels.businesses.find((label) => label.name === '개발')?.color).toBe('#2563eb');
		expect(labels.etcBusinessColor).toBe('#94a3b8');
	});

	test('keeps what a call leaves out', async () => {
		await run('task_vocabulary_set', {
			businesses: [{ name: '영업' }, { name: '개발' }, { name: '남겨 둘 사업' }],
			types: [{ name: '문서' }],
			etcBusinessColor: '#94a3b8'
		});

		const written = resultOf(await run('task_vocabulary_set', { types: [{ name: '문서' }, { name: '회의' }] }));
		expect((written.businesses as { name: string }[]).map((label) => label.name)).toEqual(['영업', '개발', '남겨 둘 사업']);
		expect((written.types as { name: string }[]).map((label) => label.name)).toEqual(['문서', '회의']);
		expect(written.etcBusinessColor).toBe('#94a3b8');
	});

	test('keeps what a label holds when a call sends the label without saying', async () => {
		await run('task_vocabulary_set', {
			businesses: [{ name: '영업', description: '고객사에 제안하고 계약하는 일' }, { name: '개발' }, { name: '남겨 둘 사업' }]
		});

		const recoloured = resultOf(await run('task_vocabulary_set', {
			businesses: [{ name: '영업', color: '#16a34a' }, { name: '개발' }, { name: '남겨 둘 사업' }]
		}));
		const kept = (recoloured.businesses as { name: string; description?: string }[]).find((label) => label.name === '영업');
		expect(kept?.description).toBe('고객사에 제안하고 계약하는 일');

		const cleared = resultOf(await run('task_vocabulary_set', {
			businesses: [{ name: '영업', description: '' }, { name: '개발' }, { name: '남겨 둘 사업' }]
		}));
		expect((cleared.businesses as { name: string; description?: string }[]).find((label) => label.name === '영업')?.description).toBeUndefined();
	});

	test('moves the work filed under a label it renames', async () => {
		await run('task_vocabulary_set', { businesses: [{ name: '영업' }, { name: '개발' }, { name: '옮겨 갈 사업' }] });
		await run('task_add', { title: '이름이 바뀔 사업의 일', business: '옮겨 갈 사업' });

		const written = resultOf(await run('task_vocabulary_set', {
			businesses: [{ name: '영업' }, { name: '개발' }, { name: '새 이름의 사업', renamedFrom: '옮겨 갈 사업' }]
		}));
		expect((written.businesses as { name: string }[]).map((label) => label.name)).toEqual(['영업', '개발', '새 이름의 사업']);

		const listed = resultOf(await run('task_list', { scope: 'all', everyWeek: true, query: '이름이 바뀔 사업의 일' }));
		expect((listed.tasks as { business: string }[]).map((task) => task.business)).toEqual(['새 이름의 사업']);
	});

	test('refuses to drop a label a task is still filed under', async () => {
		await run('task_add', { title: '개발로 남아 있을 일', business: '개발' });

		const refused = await run('task_vocabulary_set', { businesses: [{ name: '영업' }], types: [{ name: '문서' }] });
		expect(refused.status).toBe(409);
		expect((refused.body as { errorCode: string }).errorCode).toBe('task_label_in_use');
	});
});
