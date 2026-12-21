import type { MenuBarRow, MenuBarRowIcon, MenuBarSection, MenuBarSectionID } from '$lib/native-shell/menu-bar-lists';
import type { RecordTask } from '$lib/task/task-record';
import { dayIn, timeIn } from '$lib/time';
import { isTaskStatusInProgress } from '../../routes/task/task-status';
import { taskStatusIconName, taskStatusVariant } from '../../routes/task/task-status-style';
import type { AgentRunRow } from './agent-runs';
import type { AgentRunsState } from './agent-runs.svelte';
import type { ListedState } from './listed-read.svelte';
import { dueTextOf, eventDayTextOf, eventDetailTextOf, runDetailTextOf, runNoteTextOf, type MenuBarText } from './menu-bar-format';
import { dueOf, isDueUrgent } from './my-work';
import { dayShownOf, remainingEventsOf, type UpcomingEvent } from './upcoming-events';

export type MenuBarListFacts = {
	now: Date;
	timeZone: string;
	runs: { state: AgentRunsState; rows: AgentRunRow[] };
	work: { state: ListedState; tasks: RecordTask[] };
	events: { state: ListedState; events: UpcomingEvent[] };
};

export type MenuBarWords = { text: MenuBarText; taskStatusLabelOf: (status: string) => string };

export type ListedMenuBarRows = { runs: AgentRunRow[]; work: RecordTask[]; events: UpcomingEvent[] };

export type MenuBarLists = { sections: MenuBarSection[]; listed: ListedMenuBarRows };

type BuiltSection<Item> = { section: MenuBarSection | null; listed: Item[] };

const rowsShown = 30;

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
	const rows = shownOf(runs.rows).map((row) => runRowOf(row, now, text));
	const more = moreRowsOf(runs.rows.length - rows.length, text);
	return { section: sectionOf('runs', text.agentRuns, more, rows), listed: runs.rows };
}

function runRowOf(row: AgentRunRow, now: Date, text: MenuBarText): MenuBarRow {
	const note = runNoteTextOf(row, now, text);
	const startedAt = row.kind === 'working' ? Date.parse(row.startedAt ?? '') : Number.NaN;
	return {
		id: row.taskRunID,
		marker: { kind: 'dot', isFilled: row.kind === 'needs_you', icon: runIconOf(row) },
		title: row.title,
		isStrong: row.kind === 'needs_you',
		note: note === null ? null : { text: note, tone: row.kind === 'failed' ? 'urgent' : 'quiet' },
		detail: runDetailTextOf(row),
		...(Number.isFinite(startedAt) ? { startedAt } : {}),
		...(row.kind === 'working' ? { canStop: true } : {})
	};
}

function runIconOf(row: AgentRunRow): MenuBarRowIcon {
	if (row.kind === 'working') return 'spinner';
	if (row.kind === 'needs_you') return 'alert';
	if (row.kind === 'failed') return 'x';
	return 'check';
}

function workSectionOf({ now, timeZone, work }: MenuBarListFacts, words: MenuBarWords): BuiltSection<RecordTask> {
	const { text } = words;
	if (work.state === 'loading') return { section: null, listed: [] };
	if (work.state === 'failed') return { section: failedSection('work', text.myWork, null, text.myWorkFailed), listed: [] };
	const today = dayIn(timeZone, now);
	const rows = shownOf(work.tasks).map((task) => workRowOf(task, today, words));
	const more = moreRowsOf(work.tasks.length - rows.length, text);
	return { section: sectionOf('work', text.myWork, more, rows), listed: work.tasks };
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
			variant: taskStatusVariant(status),
			icon: taskStatusIconName(status)
		},
		title: task.content ?? '',
		isStrong: false,
		note: due.kind === 'none' ? null : { text: dueTextOf(due, text), tone: isDueUrgent(due) ? 'urgent' : 'quiet' },
		detail: null
	};
}

function eventsSectionOf({ now, timeZone, events }: MenuBarListFacts, text: MenuBarText): BuiltSection<UpcomingEvent> {
	if (events.state === 'loading') return { section: null, listed: [] };
	if (events.state === 'failed') return { section: failedSection('events', text.events, null, text.eventsFailed), listed: [] };
	const remaining = remainingEventsOf(events.events, now, timeZone);
	const today = dayIn(timeZone, now);
	const rows = shownOf(remaining).map((event, index) => eventRowOf(event, { isFirst: index === 0, now, today, timeZone }, text));
	const more = moreRowsOf(remaining.length - rows.length, text);
	return { section: sectionOf('events', text.events, more, rows), listed: remaining };
}

type EventPlace = { isFirst: boolean; now: Date; today: string; timeZone: string };

function eventRowOf(event: UpcomingEvent, { isFirst, now, today, timeZone }: EventPlace, text: MenuBarText): MenuBarRow {
	const dayText = eventDayTextOf(dayShownOf(event, now, timeZone), today, text);
	return {
		id: event.eventID,
		marker: {
			kind: 'time',
			text: event.isWholeDay ? text.wholeDay : timeIn(timeZone, event.startsAt),
			endText: event.isWholeDay ? null : timeIn(timeZone, event.endsAt),
			tone: isFirst ? 'accent' : 'quiet'
		},
		title: event.title,
		isStrong: isFirst,
		note: dayText === null ? null : { text: dayText, tone: 'quiet' },
		detail: eventDetailTextOf(event) || null
	};
}

function moreRowsOf(hidden: number, text: MenuBarText): string | null {
	return hidden > 0 ? text.moreRows.replace('{count}', String(hidden)) : null;
}

function shownOf<Item>(items: Item[]): Item[] {
	return items.slice(0, rowsShown);
}

function sectionOf(id: MenuBarSectionID, title: string, seeAll: string | null, rows: MenuBarRow[]): MenuBarSection | null {
	if (rows.length === 0) return null;
	return { id, title, seeAll, emptyText: null, rows };
}

function failedSection(id: MenuBarSectionID, title: string, seeAll: string | null, failureText: string): MenuBarSection {
	return { id, title, seeAll, emptyText: failureText, rows: [] };
}
