import { describe, expect, test } from 'bun:test';
import { forgetLastSeenTask, lastSeenTask, rememberTask } from '../../../src/routes/task/task-last-seen';
import type { TaskState, TaskSummary } from '../../../src/routes/task/task-types';
import { markTaskSnapshotStale, taskSnapshotGeneration } from '../../../src/routes/task/task-snapshot-storage';

const state = { completeness: 'full', peopleReady: true, tasks: [], members: [] } as unknown as TaskState;
const summary = { tasks: [], weeklyTasks: [] } as unknown as TaskSummary;

describe('what the flow screen shows before its refresh arrives', () => {
	test('an interactive card preview is never remembered as a validated board', () => {
		forgetLastSeenTask();
		rememberTask({ ...state, completeness: 'board', peopleReady: false, boardWeek: '2026-09-28' }, summary, 'scope');
		expect(lastSeenTask('scope', '2026-09-28').state).toBeNull();
	});
	test('nothing has been seen until a load succeeds', () => {
		forgetLastSeenTask();
		expect(lastSeenTask()).toEqual({ state: null, summary: null });
	});

	test('a finished load is what the next visit paints straight away', () => {
		rememberTask(state, summary);
		expect(lastSeenTask().state).toBe(state);
		expect(lastSeenTask().summary).toBe(summary);
	});

	test('shows a snapshot only to the same project, company and account', () => {
		rememberTask(state, summary, 'plane:company-a:member-a');
		expect(lastSeenTask('plane:company-a:member-a').state).toBe(state);
		expect(lastSeenTask('plane:company-a:member-b').state).toBeNull();
		expect(lastSeenTask('plane:company-b:member-a').summary).toBeNull();
	});

	test('signing out leaves nothing for the next account to open on', () => {
		rememberTask(state, summary);
		forgetLastSeenTask();
		expect(lastSeenTask().state).toBe(null);
	});
	test('a write clears stale full and week memory entries immediately, and a pre-write response cannot replace them', () => {
		const generation = taskSnapshotGeneration();
		const weekState = { ...state, completeness: 'board', boardWeek: '2026-09-28' } as unknown as TaskState;
		rememberTask(state, summary, 'scope-full', generation);
		rememberTask(weekState, summary, 'scope-board', generation);
		expect(lastSeenTask('scope-full').state).toBe(state);
		expect(lastSeenTask('scope-board', '2026-09-28').state).toBe(weekState);

		markTaskSnapshotStale();
		expect(lastSeenTask('scope-full').state).toBeNull();
		expect(lastSeenTask('scope-board', '2026-09-28').state).toBeNull();

		const staleRead = { ...state, tasks: [] };
		rememberTask(staleRead, summary, 'scope-full', generation);
		expect(lastSeenTask('scope-full').state).toBeNull();

		const freshState = { ...state, tasks: [] } as unknown as TaskState;
		rememberTask(freshState, summary, 'scope-full', taskSnapshotGeneration());
		expect(lastSeenTask('scope-full').state).toBe(freshState);
	});
	test('permission denial clears only the denied memory scope', () => {
		rememberTask(state, summary, 'scope');
		forgetLastSeenTask('scope');
		expect(lastSeenTask('scope').state).toBeNull();
	});

	test('remembers multiple board weeks in memory with bounded eviction and sign-out cleanup', async () => {
		const { runSignOutCleanups } = await import('../../../src/lib/sign-out-cleanup');
		forgetLastSeenTask();
		for (let i = 0; i < 14; i++) {
			const week = `2026-01-${String(i + 1).padStart(2, '0')}`;
			const weekState = { ...state, completeness: 'board', boardWeek: week } as unknown as TaskState;
			rememberTask(weekState, summary, 'scope');
		}
		expect(lastSeenTask('scope', '2026-01-01').state).toBeNull();
		expect(lastSeenTask('scope', '2026-01-02').state).toBeNull();
		expect(lastSeenTask('scope', '2026-01-03').state?.boardWeek).toBe('2026-01-03');
		expect(lastSeenTask('scope', '2026-01-14').state?.boardWeek).toBe('2026-01-14');
		await runSignOutCleanups();
		expect(lastSeenTask('scope', '2026-01-14').state).toBeNull();
	});
});
