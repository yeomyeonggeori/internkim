import { describe, expect, test } from 'bun:test';
import { agentRunRowsOf, hasOneRequester, isAnyRunWorking, openedIDsStillListed, shownAgentRunsOf } from '../../../src/lib/menu-bar/agent-runs';
import { currentStepOf, stepKindOf } from '../../../src/lib/menu-bar/agent-steps';
import type { TaskRunSummary } from '../../../src/routes/runs/runs-api';

const now = new Date('2026-12-16T05:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

function run(taskRunID: string, status: string, overrides: Partial<TaskRunSummary> = {}): TaskRunSummary {
	return { taskRunID, status, requesterPersonID: 'person-1', prompt: `\n  ${taskRunID} title\nsecond line`, updatedAt: minutesAgo(1), ...overrides };
}

const view = { now, openedIDs: new Set<string>(), currentSteps: new Map<string, string>() };

function finishedRuns(): TaskRunSummary[] {
	return [
		run('done-new', 'completed', { updatedAt: minutesAgo(5) }),
		run('failed-mid', 'failed', { updatedAt: minutesAgo(10) }),
		run('done-old', 'completed', { updatedAt: minutesAgo(30) }),
		run('failed-old', 'failed', { updatedAt: minutesAgo(60) })
	];
}

function activeRuns(count: number): TaskRunSummary[] {
	return Array.from({ length: count }, (_, index) => run(`active-${index}`, index % 2 === 0 ? 'running' : 'waiting_user_input'));
}

function shownIDsWith(activeCount: number): string[] {
	const rows = agentRunRowsOf([...finishedRuns(), ...activeRuns(activeCount)], view);
	return shownAgentRunsOf(rows).rows.map((row) => row.taskRunID);
}

describe('the work given to the agent', () => {
	test('puts what is working first, then what needs the person, then the finished newest first', () => {
		const runs = [
			run('done', 'completed', { updatedAt: minutesAgo(20) }),
			run('failed', 'failed', { updatedAt: minutesAgo(3) }),
			run('asking', 'waiting_approval'),
			run('working', 'running'),
			run('planned', 'planned', { updatedAt: minutesAgo(2) })
		];
		expect(agentRunRowsOf(runs, view).map((row) => [row.taskRunID, row.kind])).toEqual([
			['working', 'working'],
			['planned', 'working'],
			['asking', 'needs_you'],
			['failed', 'failed'],
			['done', 'done']
		]);
	});

	test('titles a run by the first line of what was asked and leaves out the cancelled', () => {
		const rows = agentRunRowsOf([run('one', 'completed', { result: '\nSent the draft.\nMore' }), run('gone', 'cancelled')], view);
		expect(rows).toHaveLength(1);
		expect(rows[0].title).toBe('one title');
		expect(rows[0].detail).toBe('Sent the draft.');
	});

	test('counts failed, interrupted and blocked runs as failures', () => {
		const rows = agentRunRowsOf([run('a', 'failed'), run('b', 'interrupted'), run('c', 'blocked')], view);
		expect(rows.every((row) => row.kind === 'failed')).toBe(true);
	});

	test('lists a finished run for a day after it changed, and not once it was opened', () => {
		const runs = [run('fresh', 'completed'), run('old', 'completed', { updatedAt: minutesAgo(24 * 60 + 1) }), run('opened', 'failed')];
		const rows = agentRunRowsOf(runs, { ...view, openedIDs: new Set(['opened']) });
		expect(rows.map((row) => row.taskRunID)).toEqual(['fresh']);
	});

	test('keeps a working run listed however old it is', () => {
		const rows = agentRunRowsOf([run('long', 'running', { updatedAt: minutesAgo(3 * 24 * 60) })], view);
		expect(rows.map((row) => row.taskRunID)).toEqual(['long']);
	});

	test('matches the current step by the bare conversation ID', () => {
		const rows = agentRunRowsOf([run('working', 'running', { originConversationID: 'buzz:conversation-1' })], {
			...view,
			currentSteps: new Map([['conversation-1', 'web_search']])
		});
		expect(rows[0].conversationID).toBe('conversation-1');
		expect(rows[0].stepTitle).toBe('web_search');
	});

	test('takes a list as the own runs only when one requester holds every row', () => {
		expect(hasOneRequester([])).toBe(true);
		expect(hasOneRequester([run('a', 'running'), run('b', 'completed')])).toBe(true);
		expect(hasOneRequester([run('a', 'running'), run('b', 'completed', { requesterPersonID: 'person-2' })])).toBe(false);
		expect(hasOneRequester([run('a', 'running'), run('b', 'completed', { requesterPersonID: undefined })])).toBe(false);
	});

	test('calls the agent working while a run is running or planned', () => {
		expect(isAnyRunWorking([run('a', 'planned')])).toBe(true);
		expect(isAnyRunWorking([run('a', 'waiting_user_input'), run('b', 'completed')])).toBe(false);
	});

	test('forgets opened runs once they leave the list', () => {
		expect([...openedIDsStillListed(new Set(['kept', 'gone']), [run('kept', 'completed')])]).toEqual(['kept']);
	});
});

describe('the runs the menu bar shows', () => {
	test('fills up with finished runs until three are shown, and shows every active one', () => {
		expect(shownIDsWith(0)).toEqual(['done-new', 'failed-mid', 'done-old']);
		expect(shownIDsWith(1)).toEqual(['active-0', 'done-new', 'failed-mid']);
		expect(shownIDsWith(2)).toEqual(['active-0', 'active-1', 'done-new']);
		expect(shownIDsWith(3)).toEqual(['active-0', 'active-2', 'active-1']);
		expect(shownIDsWith(5)).toEqual(['active-0', 'active-2', 'active-4', 'active-1', 'active-3']);
	});

	test('says a listed run is hidden only when one is', () => {
		expect(shownAgentRunsOf(agentRunRowsOf(finishedRuns(), view)).hasHidden).toBe(true);
		expect(shownAgentRunsOf(agentRunRowsOf(finishedRuns().slice(0, 3), view)).hasHidden).toBe(false);
		expect(shownAgentRunsOf(agentRunRowsOf(activeRuns(5), view)).hasHidden).toBe(false);
	});

	test('moves the next finished run up once one is opened', () => {
		const rows = agentRunRowsOf(finishedRuns(), { ...view, openedIDs: new Set(['failed-mid']) });
		expect(shownAgentRunsOf(rows).rows.map((row) => row.taskRunID)).toEqual(['done-new', 'done-old', 'failed-old']);
	});
});

describe('the step the agent is on', () => {
	test('is the last step still in progress', () => {
		const work = { steps: [{ title: 'event_list', status: 'in_progress' }, { title: 'file_read', status: 'in_progress' }, { title: 'web_search', status: 'completed' }] };
		expect(currentStepOf(work)).toBe('file_read');
		expect(currentStepOf({ steps: [{ title: 'web_search', status: 'completed' }] })).toBeUndefined();
		expect(currentStepOf(null)).toBeUndefined();
	});

	test('is named by what kind of work its tool does, never by the tool', () => {
		expect(stepKindOf('web_search')).toBe('search');
		expect(stepKindOf('message_search')).toBe('search');
		expect(stepKindOf('browser_read')).toBe('browse');
		expect(stepKindOf('file_write')).toBe('file');
		expect(stepKindOf('message_send')).toBe('message');
		expect(stepKindOf('event_add(team meeting)')).toBe('calendar');
		expect(stepKindOf('task_list')).toBe('read');
		expect(stepKindOf('shell')).toBe('working');
		expect(stepKindOf('')).toBe('working');
	});
});
