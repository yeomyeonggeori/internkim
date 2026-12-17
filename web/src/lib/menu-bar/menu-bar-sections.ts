import type { MenuBarRow, MenuBarSection, MenuBarSectionID, MenuBarTone } from '$lib/native-shell/menu-bar-lists';
import type { RecordTask } from '$lib/task/task-record';
import { dayIn, timeIn } from '$lib/time';
import { isTaskStatusInProgress } from '../../routes/task/task-status';
import { shownAgentRunsOf, type AgentRunRow } from './agent-runs';
import type { AgentRunsState } from './agent-runs.svelte';
import type { ListedState } from './listed-read.svelte';
import { dueTextOf, eventDetailTextOf, runDetailTextOf, runStateTextOf, type MenuBarText } from './menu-bar-format';
import { dueOf, isDueUrgent } from './my-work';
import { remainingEventsOf, type TodayEvent } from './today-events';

export type MenuBarListFacts = {
	now: Date;
	timeZone: string;
	runs: { state: AgentRunsState; rows: AgentRunRow[] };
	work: { state: ListedState; tasks: RecordTask[] };
	events: { state: ListedState; events: TodayEvent[] };
};

export type MenuBarWords = { text: MenuBarText; taskStatusLabelOf: (status: string) => string };

export type ShownMenuBarRows = { runs: AgentRunRow[]; work: RecordTask[]; events: TodayEvent[] };

export type MenuBarLists = { sections: MenuBarSection[]; shown: ShownMenuBarRows };

type BuiltSection<Item> = { section: MenuBarSection | null; shown: Item[] };

const workRowsShown = 3;

const eventRowsShown = 2;

export const nothingShown: ShownMenuBarRows = { runs: [], work: [], events: [] };

export function menuBarListsOf(facts: MenuBarListFacts, words: MenuBarWords): MenuBarLists {
	const runs = runsSectionOf(facts, words.text);
	const work = workSectionOf(facts, words);
	const events = eventsSectionOf(facts, words.text);
	return {
		sections: [runs.section, work.section, events.section].filter((section) => section !== null),
		shown: { runs: runs.shown, work: work.shown, events: events.shown }
	};
}

function runsSectionOf({ now, runs }: MenuBarListFacts, text: MenuBarText): BuiltSection<AgentRunRow> {
	if (runs.state === 'loading') return { section: null, shown: [] };
	if (runs.state === 'unavailable') return { section: failedSection('runs', text.agentRuns, null, text.agentRunsFailed), shown: [] };
	const shown = shownAgentRunsOf(runs.rows);
	const rows = shown.rows.map((row) => runRowOf(row, now, text));
	return { section: sectionOf('runs', text.agentRuns, shown.hasHidden ? text.seeAll : null, text.agentRunsEmpty, rows), shown: shown.rows };
}

function runRowOf(row: AgentRunRow, now: Date, text: MenuBarText): MenuBarRow {
	const isWorking = row.kind === 'working';
	return {
		id: row.taskRunID,
		marker: { kind: 'dot', isFilled: !isWorking },
		title: row.title,
		isStrong: !isWorking,
		note: { text: runStateTextOf(row, now, text), tone: runToneOf(row) },
		detail: runDetailTextOf(row, text)
	};
}

function runToneOf(row: AgentRunRow): MenuBarTone {
	if (row.kind === 'working') return 'quiet';
	if (row.kind === 'failed') return 'urgent';
	return 'accent';
}

function workSectionOf({ now, timeZone, work }: MenuBarListFacts, words: MenuBarWords): BuiltSection<RecordTask> {
	const { text } = words;
	if (work.state === 'loading') return { section: null, shown: [] };
	if (work.state === 'failed') return { section: failedSection('work', text.myWork, text.seeAll, text.myWorkFailed), shown: [] };
	const today = dayIn(timeZone, now);
	const shown = work.tasks.slice(0, workRowsShown);
	const rows = shown.map((task) => workRowOf(task, today, words));
	return { section: sectionOf('work', text.myWork, text.seeAll, text.myWorkEmpty, rows), shown };
}

function workRowOf(task: RecordTask, today: string, { text, taskStatusLabelOf }: MenuBarWords): MenuBarRow {
	const status = task.status ?? '';
	const due = dueOf(task.endDate, today);
	return {
		id: task.taskID,
		marker: { kind: 'badge', text: taskStatusLabelOf(status), tone: isTaskStatusInProgress(status) ? 'accent' : 'quiet' },
		title: task.content ?? '',
		isStrong: false,
		note: due.kind === 'none' ? null : { text: dueTextOf(due, text), tone: isDueUrgent(due) ? 'urgent' : 'quiet' },
		detail: null
	};
}

function eventsSectionOf({ now, timeZone, events }: MenuBarListFacts, text: MenuBarText): BuiltSection<TodayEvent> {
	if (events.state === 'loading') return { section: null, shown: [] };
	if (events.state === 'failed') return { section: failedSection('events', text.todayEvents, null, text.todayEventsFailed), shown: [] };
	const remaining = remainingEventsOf(events.events, now);
	const shown = remaining.slice(0, eventRowsShown);
	const rows = shown.map((event, index) => eventRowOf(event, index === 0, now, timeZone, text));
	const seeAll = remaining.length > shown.length ? text.seeAll : null;
	return { section: sectionOf('events', text.todayEvents, seeAll, text.todayEventsEmpty, rows), shown };
}

function eventRowOf(event: TodayEvent, isFirst: boolean, now: Date, timeZone: string, text: MenuBarText): MenuBarRow {
	return {
		id: event.eventID,
		marker: { kind: 'time', text: event.isWholeDay ? text.wholeDay : timeIn(timeZone, event.startsAt), tone: isFirst ? 'accent' : 'quiet' },
		title: event.title,
		isStrong: isFirst,
		note: null,
		detail: eventDetailTextOf(event, isFirst, now, text) || null
	};
}

function sectionOf(id: MenuBarSectionID, title: string, seeAll: string | null, emptyText: string, rows: MenuBarRow[]): MenuBarSection {
	return { id, title, seeAll, emptyText: rows.length === 0 ? emptyText : null, rows };
}

function failedSection(id: MenuBarSectionID, title: string, seeAll: string | null, failureText: string): MenuBarSection {
	return { id, title, seeAll, emptyText: failureText, rows: [] };
}
