import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { taskText } from '../../../src/routes/task/text';
import type { Task, TaskSummary } from '../../../src/routes/task/task-types';
import { OptimisticPatchStack, type OptimisticTaskMutator } from '../../../src/routes/task/task-persistence';

type Deferred<T> = {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (error: Error) => void;
};

function createDeferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

const moveResponses: Promise<void>[] = [];
const recordedMoves: Array<{ taskID: string; targetStatus: string }> = [];

const originalTaskApi = { ...(await import('../../../src/routes/task/task-api')) };

mock.module('../../../src/routes/task/task-api', () => ({
	...originalTaskApi,
	moveTaskOnBoard: async (request: { taskID: string; targetStatus: string }) => {
		recordedMoves.push({ taskID: request.taskID, targetStatus: request.targetStatus });
		const next = moveResponses.shift();
		if (next) return next;
	}
}));

const originalState = Reflect.get(globalThis, '$state');
Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
const { TaskBoardController } = await import('../../../src/routes/task/task-board-controller.svelte');

afterAll(() => {
	mock.module('../../../src/routes/task/task-api', () => originalTaskApi);
	if (originalState === undefined) Reflect.deleteProperty(globalThis, '$state');
	else Reflect.set(globalThis, '$state', originalState);
});

describe('TaskBoardController concurrent drags', () => {
	beforeEach(() => {
		moveResponses.length = 0;
		recordedMoves.length = 0;
	});

	test('keeps sibling optimistic moves intact when an overlapping drag fails and rejects duplicate pending moves', async () => {
		const taskA = taskOf({ id: 'task-a', content: 'Task A', status: 'planned' });
		const taskB = taskOf({ id: 'task-b', content: 'Task B', status: 'planned' });
		const stack = new OptimisticPatchStack<TaskSummary>();
		let summary = taskSummary([taskA, taskB]);
		stack.setBase(summary);

		const applyOptimistic: OptimisticTaskMutator = (transform) =>
			stack.add(
				(current) => ({ ...current, tasks: transform(current.tasks) }),
				(next) => {
					summary = next;
				}
			);

		const controller = new TaskBoardController();
		controller.sync({
			text: taskText.ko,
			loadTask: async () => true,
			currentWeek: () => '26W23',
			getSummary: () => summary,
			setSummary: (next) => {
				summary = next;
			},
			setPageErrorMessage: () => {},
			applyOptimistic
		});

		const moveA = createDeferred<void>();
		const moveB = createDeferred<void>();
		moveResponses.push(moveA.promise, moveB.promise);

		const pendingA = controller.moveTaskOnBoard({ taskID: 'task-a', targetStatus: 'in_progress' });
		await Promise.resolve();
		expect(controller.isTaskPending('task-a')).toBe(true);
		expect(summary.tasks.find((t) => t.id === 'task-a')?.status).toBe('in_progress');

		// Duplicate drag on already-pending task-a must be ignored.
		await controller.moveTaskOnBoard({ taskID: 'task-a', targetStatus: 'completed' });
		expect(recordedMoves).toHaveLength(1);

		// Concurrent drag on sibling task-b proceeds independently.
		const pendingB = controller.moveTaskOnBoard({ taskID: 'task-b', targetStatus: 'completed' });
		await Promise.resolve();
		expect(controller.isTaskPending('task-b')).toBe(true);
		expect(summary.tasks.map((t) => [t.id, t.status])).toEqual([
			['task-a', 'in_progress'],
			['task-b', 'completed']
		]);

		// task-a fails while task-b is still in flight -> ONLY task-a rolls back!
		moveA.reject(new Error('save failed'));
		await pendingA;
		expect(controller.isTaskPending('task-a')).toBe(false);
		expect(controller.isTaskPending('task-b')).toBe(true);
		expect(summary.tasks.map((t) => [t.id, t.status])).toEqual([
			['task-a', 'planned'],
			['task-b', 'completed']
		]);

		// task-b succeeds cleanly.
		moveB.resolve();
		await pendingB;
		expect(controller.isTaskPending('task-b')).toBe(false);
		expect(summary.tasks.map((t) => [t.id, t.status])).toEqual([
			['task-a', 'planned'],
			['task-b', 'completed']
		]);
	});

	test('refuses dragging an optimistic task card', async () => {
		const optimisticTask = taskOf({ id: 'optimistic-task-1', content: 'Saving...', status: 'planned' });
		let summary = taskSummary([optimisticTask]);
		const controller = new TaskBoardController();
		controller.sync({
			text: taskText.ko,
			loadTask: async () => true,
			currentWeek: () => '26W23',
			getSummary: () => summary,
			setSummary: (next) => {
				summary = next;
			},
			setPageErrorMessage: () => {}
		});

		await controller.moveTaskOnBoard({ taskID: 'optimistic-task-1', targetStatus: 'in_progress' });
		expect(recordedMoves).toHaveLength(0);
		expect(summary.tasks[0].status).toBe('planned');
	});
});

function taskOf(overrides: Partial<Task>): Task {
	return {
		id: 'task-1',
		ownerID: 'member-1',
		ownerName: '이샘플',
		participantIDs: ['member-1'],
		participantNames: ['이샘플'],
		business: null,
		type: null,
		content: '업무',
		size: 'M',
		status: 'planned',
		weekCode: '26W23',
		canUpdate: true,
		...overrides
	};
}

function taskSummary(tasks: Task[]): TaskSummary {
	return {
		window: { kind: 'history' },
		peopleReady: true,
		week: {
			code: '26W23',
			startISO: '2026-06-01',
			endISO: '2026-06-07',
			previous: '26W22',
			next: '26W24',
			isCurrent: true
		},
		members: [],
		tasks,
		metrics: {
			totalTasks: tasks.length,
			completedTasks: 0,
			requestedTasks: 0,
			pausedTasks: 0,
			stoppedTasks: 0,
			statusCounts: {},
			businessCounts: {},
			typeCounts: {}
		},
		definitions: { categories: [], types: [], sizes: [] },
		statusOptions: ['requested', 'planned', 'in_progress', 'completed'],
		currentUserEmail: 'member@example.com',
		currentUserName: '이샘플',
		isAdmin: false
	};
}
