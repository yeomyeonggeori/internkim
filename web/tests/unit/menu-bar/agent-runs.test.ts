import { describe, expect, test } from 'bun:test';
import { agentRunRowsOf, hasOneRequester, isAnyRunWorking } from '../../../src/lib/menu-bar/agent-runs';
import type { TaskRunSummary } from '../../../src/routes/runs/runs-api';

const now = new Date('2026-12-16T05:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

function run(taskRunID: string, status: string, overrides: Partial<TaskRunSummary> = {}): TaskRunSummary {
	return { taskRunID, status, requesterPersonID: 'person-1', prompt: `\n  ${taskRunID} title\nsecond line`, updatedAt: minutesAgo(1), ...overrides };
}

const view = { now };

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

	test('lists a finished run for six hours after it changed, opened or not', () => {
		const runs = [run('fresh', 'completed'), run('old', 'completed', { updatedAt: minutesAgo(6 * 60 + 1) }), run('opened', 'failed')];
		const rows = agentRunRowsOf(runs, view);
		expect(rows.map((row) => row.taskRunID)).toEqual(['fresh', 'opened']);
	});

	test('fills up to five with finished runs, newest first', () => {
		const finished = Array.from({ length: 7 }, (_, index) => run(`done-${index}`, 'completed', { updatedAt: minutesAgo(index + 1) }));
		const rows = agentRunRowsOf([...activeRuns(2), ...finished], view);
		expect(rows.map((row) => row.taskRunID)).toEqual(['active-0', 'active-1', 'done-0', 'done-1', 'done-2']);
	});

	test('lists every unfinished run even past five, and no finished one then', () => {
		const rows = agentRunRowsOf([...activeRuns(7), ...finishedRuns()], view);
		expect(rows.map((row) => row.taskRunID)).toEqual(['active-0', 'active-2', 'active-4', 'active-6', 'active-1', 'active-3', 'active-5']);
	});

	test('keeps a working run listed however old it is', () => {
		const rows = agentRunRowsOf([run('long', 'running', { updatedAt: minutesAgo(3 * 24 * 60) })], view);
		expect(rows.map((row) => row.taskRunID)).toEqual(['long']);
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

});


