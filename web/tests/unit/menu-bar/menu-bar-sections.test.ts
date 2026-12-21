import { describe, expect, test } from 'bun:test';
import { agentRunRowsOf } from '../../../src/lib/menu-bar/agent-runs';
import { menuBarListsOf, type MenuBarListFacts, type MenuBarWords } from '../../../src/lib/menu-bar/menu-bar-sections';
import type { MenuBarRow } from '../../../src/lib/native-shell/menu-bar-lists';
import { menuBarText } from '../../../src/lib/menu-bar/text';
import type { UpcomingEvent } from '../../../src/lib/menu-bar/upcoming-events';
import type { RecordTask } from '../../../src/lib/task/task-record';
import type { TaskRunSummary } from '../../../src/routes/runs/runs-api';

const now = new Date('2026-12-16T05:14:00.000Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

const statusLabels: Record<string, string> = { in_progress: '진행', planned: '예정', requested: '요청' };

const words: MenuBarWords = { text: menuBarText.ko, taskStatusLabelOf: (status) => statusLabels[status] ?? status };

const runs: TaskRunSummary[] = [
	{ taskRunID: 'run-failed', status: 'failed', prompt: '이샘플 보고서 정리', updatedAt: minutesAgo(30) },
	{ taskRunID: 'run-done', status: 'completed', prompt: '박예시에게 초안 보내기', result: '초안을 보냈어요.\n자세한 내용', updatedAt: minutesAgo(12) },
	{ taskRunID: 'run-asking', status: 'waiting_user_input', prompt: '최견본과 회의 잡기', updatedAt: minutesAgo(2) },
	{ taskRunID: 'run-working', status: 'running', prompt: '시장 조사', originConversationID: 'buzz:conversation-1', createdAt: minutesAgo(4), updatedAt: minutesAgo(1) }
];

const tasks: RecordTask[] = [
	{ taskID: 'task-1', status: 'in_progress', content: '주간 보고', endDate: '2026-12-16' },
	{ taskID: 'task-2', status: 'planned', content: '견적서 검토', endDate: '2026-12-18' },
	{ taskID: 'task-3', status: 'requested', content: '자료 정리' },
	{ taskID: 'task-4', status: 'planned', content: '다음 주 준비', endDate: '2026-12-19' }
];

const events: UpcomingEvent[] = [
	{ eventID: 'ended', title: '아침 회의', location: '', startsAt: '2026-12-16T04:00:00.000Z', endsAt: '2026-12-16T05:00:00.000Z', isWholeDay: false },
	{ eventID: 'next', title: '고객 미팅', location: '회의실 B', startsAt: '2026-12-16T06:00:00.000Z', endsAt: '2026-12-16T07:00:00.000Z', isWholeDay: false },
	{ eventID: 'after', title: '팀 회고', location: '온라인', startsAt: '2026-12-16T07:30:00.000Z', endsAt: '2026-12-16T08:00:00.000Z', isWholeDay: false },
	{ eventID: 'last', title: '마감 점검', location: '', startsAt: '2026-12-16T09:00:00.000Z', endsAt: '2026-12-16T09:30:00.000Z', isWholeDay: false }
];

function factsAt(moment: Date, overrides: Partial<MenuBarListFacts> = {}): MenuBarListFacts {
	const rows = agentRunRowsOf(runs, { now: moment });
	return {
		now: moment,
		timeZone: 'Asia/Seoul',
		runs: { state: 'listed', rows },
		work: { state: 'listed', tasks },
		events: { state: 'listed', events },
		...overrides
	};
}

describe('the sections sent to the menu bar', () => {
	test('carry every word, marker and tone of a full example', () => {
		const runRows: MenuBarRow[] = [
			{ id: 'run-working', marker: { kind: 'dot', isFilled: false, icon: 'spinner' }, title: '시장 조사', isStrong: false, note: null, detail: null, startedAt: Date.parse(minutesAgo(4)), canStop: true },
			{ id: 'run-asking', marker: { kind: 'dot', isFilled: true, icon: 'alert' }, title: '최견본과 회의 잡기', isStrong: true, note: { text: '2분 전', tone: 'quiet' }, detail: null },
			{ id: 'run-done', marker: { kind: 'dot', isFilled: false, icon: 'check' }, title: '박예시에게 초안 보내기', isStrong: false, note: { text: '12분 전', tone: 'quiet' }, detail: '초안을 보냈어요.' },
			{ id: 'run-failed', marker: { kind: 'dot', isFilled: false, icon: 'x' }, title: '이샘플 보고서 정리', isStrong: false, note: { text: '30분 전', tone: 'urgent' }, detail: null }
		];
		const workRows: MenuBarRow[] = [
			{ id: 'task-1', marker: { kind: 'badge', text: '진행', tone: 'accent', variant: 'default', icon: 'loader' }, title: '주간 보고', isStrong: false, note: { text: '오늘까지', tone: 'urgent' }, detail: null },
			{ id: 'task-2', marker: { kind: 'badge', text: '예정', tone: 'quiet', variant: 'outline', icon: 'calendar' }, title: '견적서 검토', isStrong: false, note: { text: '금요일', tone: 'quiet' }, detail: null },
			{ id: 'task-3', marker: { kind: 'badge', text: '요청', tone: 'quiet', variant: 'outline', icon: 'send' }, title: '자료 정리', isStrong: false, note: null, detail: null },
			{ id: 'task-4', marker: { kind: 'badge', text: '예정', tone: 'quiet', variant: 'outline', icon: 'calendar' }, title: '다음 주 준비', isStrong: false, note: { text: '토요일', tone: 'quiet' }, detail: null }
		];
		const eventRows: MenuBarRow[] = [
			{ id: 'next', marker: { kind: 'time', text: '15:00', endText: '16:00', tone: 'accent' }, title: '고객 미팅', isStrong: true, note: null, detail: '회의실 B' },
			{ id: 'after', marker: { kind: 'time', text: '16:30', endText: '17:00', tone: 'quiet' }, title: '팀 회고', isStrong: false, note: null, detail: '온라인' },
			{ id: 'last', marker: { kind: 'time', text: '18:00', endText: '18:30', tone: 'quiet' }, title: '마감 점검', isStrong: false, note: null, detail: null }
		];
		expect(menuBarListsOf(factsAt(now), words).sections).toEqual([
			{ id: 'runs', title: '최근 작업 기록', seeAll: null, emptyText: null, rows: runRows },
			{ id: 'work', title: '이번 주 내 업무', seeAll: null, emptyText: null, rows: workRows },
			{ id: 'events', title: '일정', seeAll: null, emptyText: null, rows: eventRows }
		]);
	});

	test('show at most thirty rows and point the rest at the app', () => {
		const manyTasks: RecordTask[] = Array.from({ length: 35 }, (_, index) => ({ taskID: `task-${index}`, status: 'planned', content: `업무 ${index}` }));
		const lists = menuBarListsOf(factsAt(now, { work: { state: 'listed', tasks: manyTasks } }), words);
		const workSection = lists.sections.find((section) => section.id === 'work');
		expect([workSection?.rows.length, workSection?.rows.at(-1)?.id]).toEqual([30, 'task-29']);
		expect(workSection?.seeAll).toBe('앱에서 5개 더 보기');
		expect(lists.listed.work.length).toBe(35);
	});

	test('mark a failed run urgent once it is shown', () => {
		const failed = agentRunRowsOf([runs[0]], { now });
		const [section] = menuBarListsOf(factsAt(now, { runs: { state: 'listed', rows: failed } }), words).sections;
		expect([section.rows[0].marker, section.rows[0].note]).toEqual([{ kind: 'dot', isFilled: false, icon: 'x' }, { text: '30분 전', tone: 'urgent' }]);
		expect(section.seeAll).toBeNull();
	});

	test('let an ended event give way to the next one', () => {
		const lists = menuBarListsOf(factsAt(new Date('2026-12-16T07:05:00.000Z')), words);
		const eventsSection = lists.sections.find((section) => section.id === 'events');
		expect(eventsSection?.rows.map((row) => [row.id, row.isStrong, row.detail])).toEqual([
			['after', true, '온라인'],
			['last', false, null]
		]);
		expect(eventsSection?.seeAll).toBeNull();
		expect(lists.listed.events.map((event) => event.eventID)).toEqual(['after', 'last']);
	});

	test('mark a whole-day event and an event already on', () => {
		const wholeDay: UpcomingEvent = { eventID: 'off', title: '휴가', location: '', startsAt: '2026-12-15T15:00:00.000Z', endsAt: '2026-12-16T15:00:00.000Z', isWholeDay: true };
		const lists = menuBarListsOf(factsAt(new Date('2026-12-16T06:10:00.000Z'), { events: { state: 'listed', events: [wholeDay, events[1]] } }), words);
		expect(lists.sections.find((section) => section.id === 'events')?.rows.map((row) => [row.marker, row.detail])).toEqual([
			[{ kind: 'time', text: '15:00', endText: '16:00', tone: 'accent' }, '회의실 B'],
			[{ kind: 'time', text: '종일', endText: null, tone: 'quiet' }, null]
		]);
	});

	test('leave out a section still loading and say why a failed one is empty', () => {
		const sections = menuBarListsOf(factsAt(now, { runs: { state: 'loading', rows: [] }, work: { state: 'failed', tasks: [] } }), words).sections;
		expect(sections.map((section) => [section.id, section.emptyText, section.rows.length])).toEqual([
			['work', '업무를 불러오지 못했어요.', 0],
			['events', null, 3]
		]);
	});

	test('leave out a section with nothing in it', () => {
		const empty = factsAt(now, { runs: { state: 'listed', rows: [] }, work: { state: 'listed', tasks: [] }, events: { state: 'listed', events: [] } });
		expect(menuBarListsOf(empty, words).sections).toEqual([]);
	});

	test('list the coming days after today, each named by its day', () => {
		const coming: UpcomingEvent[] = [
			{ eventID: 'friday', title: '분기 회의', location: '', startsAt: '2026-12-18T01:00:00.000Z', endsAt: '2026-12-18T02:00:00.000Z', isWholeDay: false },
			{ eventID: 'tomorrow-off', title: '반차', location: '', startsAt: '2026-12-16T15:00:00.000Z', endsAt: '2026-12-17T15:00:00.000Z', isWholeDay: true },
			{ eventID: 'tomorrow', title: '면접', location: '', startsAt: '2026-12-17T00:30:00.000Z', endsAt: '2026-12-17T01:00:00.000Z', isWholeDay: false },
			events[1]
		];
		const lists = menuBarListsOf(factsAt(now, { events: { state: 'listed', events: coming } }), words);
		expect(lists.sections.find((section) => section.id === 'events')?.rows.map((row) => [row.id, row.note?.text ?? null])).toEqual([
			['next', null],
			['tomorrow', '내일'],
			['tomorrow-off', '내일'],
			['friday', '금요일']
		]);
	});

	test('speak English when the page does', () => {
		const english: MenuBarWords = { text: menuBarText.en, taskStatusLabelOf: (status) => status };
		const [runsSection] = menuBarListsOf(factsAt(now), english).sections;
		expect([runsSection.title, runsSection.seeAll, runsSection.rows[2].note?.text]).toEqual(['Recent Task Runs', null, '12 min ago']);
	});
});
