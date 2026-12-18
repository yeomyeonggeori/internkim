import { describe, expect, test } from 'bun:test';
import type { AgentRunRow } from '../../../src/lib/menu-bar/agent-runs';
import { menuBarOpeningOf } from '../../../src/lib/menu-bar/menu-bar-open';
import type { ListedMenuBarRows } from '../../../src/lib/menu-bar/menu-bar-sections';
import { menuBarOpenOf } from '../../../src/lib/native-shell/menu-bar-lists';

function runRow(taskRunID: string, kind: AgentRunRow['kind'], conversationID: string | undefined): AgentRunRow {
	return { taskRunID, title: taskRunID, kind, detail: '', stepTitle: undefined, updatedAt: undefined, conversationID, replyTargetID: undefined };
}

const workingRow = runRow('run-working', 'working', 'conversation-1');

const listed: ListedMenuBarRows = {
	runs: [workingRow, runRow('run-done', 'done', undefined)],
	work: [{ taskID: 'task-1', status: 'planned' }],
	events: [{ eventID: 'event-1', title: '고객 미팅', location: '', startsAt: '', endsAt: '', isWholeDay: false }]
};

describe('a request from the menu bar to open something', () => {
	test('is read only when it names a known section and a row or none', () => {
		expect(menuBarOpenOf({ section: 'runs', rowID: 'run-1' })).toEqual({ section: 'runs', rowID: 'run-1' });
		expect(menuBarOpenOf({ section: 'events', rowID: null })).toEqual({ section: 'events', rowID: null });
		expect(menuBarOpenOf({ section: 'mail', rowID: null })).toBeNull();
		expect(menuBarOpenOf({ section: 'work' })).toBeNull();
		expect(menuBarOpenOf({ section: 'work', rowID: 7 })).toBeNull();
		expect(menuBarOpenOf({ section: 'work', rowID: null, path: '/elsewhere' })).toBeNull();
		expect(menuBarOpenOf(null)).toBeNull();
	});

	test('opens a run in its conversation, or its detail without one, and marks only a finished one opened', () => {
		expect(menuBarOpeningOf({ section: 'runs', rowID: 'run-working' }, listed, 'samplecompany')).toEqual({
			openedRunID: null,
			runInConversation: { taskRunID: 'run-working', kind: 'working', conversationID: 'conversation-1', replyTargetID: undefined }
		});
		expect(menuBarOpeningOf({ section: 'runs', rowID: 'run-done' }, listed, 'samplecompany')).toEqual({ path: '/samplecompany/runs/run-done', openedRunID: 'run-done', runInConversation: null });
	});

	test('opens the task and the calendar for their rows', () => {
		expect(menuBarOpeningOf({ section: 'work', rowID: 'task-1' }, listed, 'samplecompany')).toEqual({ path: '/samplecompany/task?task=task-1', openedRunID: null, runInConversation: null });
		expect(menuBarOpeningOf({ section: 'events', rowID: 'event-1' }, listed, 'samplecompany')).toEqual({ path: '/samplecompany/calendar', openedRunID: null, runInConversation: null });
	});

	test('opens the section itself for no row and for a row no longer listed', () => {
		expect(menuBarOpeningOf({ section: 'runs', rowID: null }, listed, 'samplecompany')).toEqual({ path: '/samplecompany/runs', openedRunID: null, runInConversation: null });
		expect(menuBarOpeningOf({ section: 'runs', rowID: 'run-gone' }, listed, 'samplecompany')).toEqual({ path: '/samplecompany/runs', openedRunID: null, runInConversation: null });
		expect(menuBarOpeningOf({ section: 'work', rowID: 'task-gone' }, listed, 'samplecompany')).toEqual({ path: '/samplecompany/task', openedRunID: null, runInConversation: null });
		expect(menuBarOpeningOf({ section: 'events', rowID: null }, listed, 'samplecompany')).toEqual({ path: '/samplecompany/calendar', openedRunID: null, runInConversation: null });
	});
});
