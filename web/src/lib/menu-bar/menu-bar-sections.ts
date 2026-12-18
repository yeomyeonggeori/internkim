import type { MenuBarRow, MenuBarSection, MenuBarSectionID, MenuBarTone } from '$lib/native-shell/menu-bar-lists';
import type { RecordTask } from '$lib/task/task-record';
import { dayIn, timeIn } from '$lib/time';
import { isTaskStatusInProgress } from '../../routes/task/task-status';
import { taskStatusVariant } from '../../routes/task/task-status-style';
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

export type ListedMenuBarRows = { runs: AgentRunRow[]; work: RecordTask[]; events: TodayEvent[] };

export type MenuBarLists = { sections: MenuBarSection[]; listed: ListedMenuBarRows };

type SectionRows = { shown: MenuBarRow[]; all: MenuBarRow[] };

type BuiltSection<Item> = { section: MenuBarSection | null; listed: Item[] };

const workRowsShown = 3;

const eventRowsShown = 2;

const panelRowsShown = 30;

export const nothingListed: ListedMenuBarRows = { runs: [], work: [], events: [] };

export function menuBarListsOf(facts: MenuBarListFacts, words: MenuBarWords): MenuBarLists {
	const runs = runsSectionOf(facts, words.text);
	const work = workSectionOf(facts, words);
	const events = eventsSectionOf(facts, words.text);
	return {
		sections: [runs.section, work.section, events.section].filter((section) => section !== null),
		listed: { runs: runs.listed, work: work.listed, events: events.listed }
	};
}

function runsSectionOf({ now, runs }: MenuBarListFacts, text: MenuBarText): BuiltSection<AgentRunRow> {
	if (runs.state === 'loading') return { section: null, listed: [] };
	if (runs.state === 'unavailable') return { section: failedSection('runs', text.agentRuns, null, text.agentRunsFailed), listed: [] };
	const shown = shownAgentRunsOf(runs.rows);
	const rowOf = (row: AgentRunRow) => runRowOf(row, now, text);
	const rows = { shown: shown.rows.map(rowOf), all: panelRowsOf(runs.rows).map(rowOf) };
	return { section: sectionOf('runs', text.agentRuns, shown.hasHidden ? text.seeAll : null, text.agentRunsEmpty, rows), listed: runs.rows };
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
	if (work.state === 'loading') return { section: null, listed: [] };
	if (work.state === 'failed') return { section: failedSection('work', text.myWork, text.seeAll, text.myWorkFailed), listed: [] };
	const today = dayIn(timeZone, now);
	const rowOf = (task: RecordTask) => workRowOf(task, today, words);
	const rows = { shown: work.tasks.slice(0, workRowsShown).map(rowOf), all: panelRowsOf(work.tasks).map(rowOf) };
	return { section: sectionOf('work', text.myWork, text.seeAll, text.myWorkEmpty, rows), listed: work.tasks };
}

function workRowOf(task: RecordTask, today: string, { text, taskStatusLabelOf }: MenuBarWords): MenuBarRow {
	const status = task.status ?? '';
	const due = dueOf(task.endDate, today);
	return {
		id: task.taskID,
		marker: {
			kind: 'badge',
			text: taskStatusLabelOf(status),
			tone: isTaskStatusInProgress(status) ? 'accent' : 'quiet',
			variant: taskStatusVariant(status)
		},
		title: task.content ?? '',
		isStrong: false,
		note: due.kind === 'none' ? null : { text: dueTextOf(due, text), tone: isDueUrgent(due) ? 'urgent' : 'quiet' },
		detail: null
	};
}

function eventsSectionOf({ now, timeZone, events }: MenuBarListFacts, text: MenuBarText): BuiltSection<TodayEvent> {
	if (events.state === 'loading') return { section: null, listed: [] };
	if (events.state === 'failed') return { section: failedSection('events', text.todayEvents, null, text.todayEventsFailed), listed: [] };
	const remaining = remainingEventsOf(events.events, now);
	const all = panelRowsOf(remaining).map((event, index) => eventRowOf(event, index === 0, now, timeZone, text));
	const rows = { shown: all.slice(0, eventRowsShown), all };
	const seeAll = remaining.length > eventRowsShown ? text.seeAll : null;
	return { section: sectionOf('events', text.todayEvents, seeAll, text.todayEventsEmpty, rows), listed: remaining };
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

function panelRowsOf<Item>(items: Item[]): Item[] {
	return items.slice(0, panelRowsShown);
}

function sectionOf(id: MenuBarSectionID, title: string, seeAll: string | null, emptyText: string, rows: SectionRows): MenuBarSection {
	return { id, title, seeAll, emptyText: rows.shown.length === 0 ? emptyText : null, rows: rows.shown, allRows: rows.all };
}

function failedSection(id: MenuBarSectionID, title: string, seeAll: string | null, failureText: string): MenuBarSection {
	return { id, title, seeAll, emptyText: failureText, rows: [], allRows: [] };
}
