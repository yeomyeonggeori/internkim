import { describe, expect, test } from 'bun:test';
import { forgetLastSeenTask, lastSeenTask, rememberTask } from '../../../src/routes/task/task-last-seen';
import type { TaskState, TaskSummary } from '../../../src/routes/task/task-types';
import { markTaskSnapshotStale, taskSnapshotGeneration } from '../../../src/routes/task/task-snapshot-storage';
import type { TaskWindow } from '../../../src/lib/task/task-window';

const board = (weekStartISO: string): TaskWindow => ({ kind: 'board', weekStartISO });
const week: TaskWindow = { kind: 'period', fromDate: '2026-09-28', toDate: '2026-10-04' };
const state = { window: board('2026-09-28'), peopleReady: true, tasks: [], members: [] } as unknown as TaskState;
const summary = { tasks: [], weeklyTasks: [] } as unknown as TaskSummary;

describe('what the task screen shows before its refresh arrives', () => {
	test('an interactive card preview is never remembered as a validated window', () => {
		forgetLastSeenTask();
		rememberTask({ ...state, peopleReady: false }, summary, 'scope');
		expect(lastSeenTask('scope', board('2026-09-28')).state).toBeNull();
	});

	test('nothing has been seen until a load succeeds', () => {
		forgetLastSeenTask();
		expect(lastSeenTask('scope', board('2026-09-28'))).toEqual({ state: null, summary: null });
	});

	test('a finished load is what the next visit to the same window paints straight away', () => {
		rememberTask(state, summary, 'scope');
		expect(lastSeenTask('scope', board('2026-09-28')).state).toBe(state);
		expect(lastSeenTask('scope', board('2026-09-28')).summary).toBe(summary);
		expect(lastSeenTask('scope', week).state).toBeNull();
	});

	test('the table and the board of one week are remembered apart', () => {
		const weekState = { ...state, window: week } as unknown as TaskState;
		rememberTask(state, summary, 'scope');
		rememberTask(weekState, summary, 'scope');
		expect(lastSeenTask('scope', board('2026-09-28')).state).toBe(state);
		expect(lastSeenTask('scope', week).state).toBe(weekState);
	});

	test('shows a snapshot only to the same project, company and account', () => {
		rememberTask(state, summary, 'plane:company-a:member-a');
		expect(lastSeenTask('plane:company-a:member-a', board('2026-09-28')).state).toBe(state);
		expect(lastSeenTask('plane:company-a:member-b', board('2026-09-28')).state).toBeNull();
		expect(lastSeenTask('plane:company-b:member-a', board('2026-09-28')).summary).toBeNull();
	});

	test('signing out leaves nothing for the next account to open on', () => {
		rememberTask(state, summary, 'scope');
		forgetLastSeenTask();
		expect(lastSeenTask('scope', board('2026-09-28')).state).toBeNull();
	});

	test('a write clears remembered windows immediately, and a pre-write response cannot replace them', () => {
		const generation = taskSnapshotGeneration();
		rememberTask(state, summary, 'scope', generation);
		expect(lastSeenTask('scope', board('2026-09-28')).state).toBe(state);

		markTaskSnapshotStale();
		expect(lastSeenTask('scope', board('2026-09-28')).state).toBeNull();

		rememberTask({ ...state, tasks: [] }, summary, 'scope', generation);
		expect(lastSeenTask('scope', board('2026-09-28')).state).toBeNull();

		const freshState = { ...state, tasks: [] } as unknown as TaskState;
		rememberTask(freshState, summary, 'scope', taskSnapshotGeneration());
		expect(lastSeenTask('scope', board('2026-09-28')).state).toBe(freshState);
	});

	test('permission denial clears the denied memory scope', () => {
		rememberTask(state, summary, 'scope');
		forgetLastSeenTask('scope');
		expect(lastSeenTask('scope', board('2026-09-28')).state).toBeNull();
	});

	test('remembers several windows in memory with bounded eviction and sign-out cleanup', async () => {
		const { runSignOutCleanups } = await import('../../../src/lib/sign-out-cleanup');
		forgetLastSeenTask();
		for (let index = 0; index < 14; index++) {
			const weekStartISO = `2026-01-${String(index + 1).padStart(2, '0')}`;
			rememberTask({ ...state, window: board(weekStartISO) } as unknown as TaskState, summary, 'scope');
		}
		expect(lastSeenTask('scope', board('2026-01-01')).state).toBeNull();
		expect(lastSeenTask('scope', board('2026-01-02')).state).toBeNull();
		expect(lastSeenTask('scope', board('2026-01-03')).state?.window).toEqual(board('2026-01-03'));
		expect(lastSeenTask('scope', board('2026-01-14')).state?.window).toEqual(board('2026-01-14'));
		await runSignOutCleanups();
		expect(lastSeenTask('scope', board('2026-01-14')).state).toBeNull();
	});
});
