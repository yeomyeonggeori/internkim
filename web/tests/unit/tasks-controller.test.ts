import { describe, expect, test } from 'bun:test';
import { taskText } from '../../src/routes/task/text';
import type { TaskMember, TaskSummary, Task } from '../../src/routes/task/task-types';

describe('flow tasks controller', () => {
	test('fresh cards open and edit before people load without dropping unseen participants or draft changes', async () => {
		const originalState = Reflect.get(globalThis, '$state');
		const originalDerived = Reflect.get(globalThis, '$derived');
		Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
		Reflect.set(globalThis, '$derived', <Value>(value: Value): Value => value);
		try {
			const { createTasksController } = await import('../../src/routes/task/tasks-controller.svelte');
			const controller = createTasksController();
			const task = taskOf({ id: 'task', participantIDs: ['viewer', 'other'], participantNames: ['이샘플', '박예시'], canUpdate: true });
			const preview = taskSummary({ window: { kind: 'board', weekStartISO: '2026-06-01' }, peopleReady: false, currentUserEmail: 'viewer@example.com', members: [taskMember({ id: 'viewer', email: 'viewer@example.com' })], tasks: [task] });
			const sync = (summary: TaskSummary | null) => controller.sync({ summary, text: taskText.ko, loadTask: async () => true, setPageErrorMessage: () => {} });
			sync(preview);
			expect(controller.canUpdateTask(task)).toBe(true);
			controller.openTask(task);
			controller.editor.startEditingTask();
			expect(controller.editor.isEditingTask).toBe(true);
			if (!controller.taskDraft) throw new Error('The fetched card did not open');
			controller.taskDraft.content = 'Unsaved edit';
			controller.setParticipantIDs(['viewer']);
			controller.removeParticipantID('other');
			expect(controller.taskDraft.participantIDs).toEqual(['viewer', 'other']);
			expect(controller.canManageTaskAssignment(task)).toBe(false);
			expect(await controller.setTaskParent('task', 'parent')).toBe(false);
			expect(await controller.setTaskParents(['task'], 'parent')).toBe(false);
			sync({ ...preview, window: { kind: 'history' }, peopleReady: true });
			expect(controller.taskDraft.content).toBe('Unsaved edit');
			expect(controller.taskDraft.participantIDs).toEqual(['viewer', 'other']);
			expect(controller.editor.isEditingTask).toBe(true);
			sync(null);
			expect(controller.taskDraft).toBeNull();
		} finally {
			if (originalState === undefined) Reflect.deleteProperty(globalThis, '$state');
			else Reflect.set(globalThis, '$state', originalState);
			if (originalDerived === undefined) Reflect.deleteProperty(globalThis, '$derived');
			else Reflect.set(globalThis, '$derived', originalDerived);
		}
	});
	test('does not save a task when the current member cannot update it', async () => {
		const originalState = Reflect.get(globalThis, '$state');
		const originalDerived = Reflect.get(globalThis, '$derived');
		Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
		Reflect.set(globalThis, '$derived', <Value>(value: Value): Value => value);
		const { createTasksController } = await import('../../src/routes/task/tasks-controller.svelte');
		const controller = createTasksController();
		const task = taskOf({
			ownerID: 'owner',
			participantIDs: ['participant']
		});
		let saveRequestCount = 0;
		const originalFetch = globalThis.fetch;
		const fetchMock: typeof fetch = Object.assign(async () => {
			saveRequestCount += 1;
			return new Response(null, { status: 200 });
		}, { preconnect: originalFetch.preconnect });
		globalThis.fetch = fetchMock;

		try {
			controller.sync({
				summary: taskSummary({
					currentUserEmail: 'viewer@example.com',
					members: [
						taskMember({ id: 'owner', email: 'owner@example.com' }),
						taskMember({ id: 'participant', email: 'participant@example.com' }),
						taskMember({ id: 'viewer', email: 'viewer@example.com' })
					],
					tasks: [task]
				}),
				text: taskText.ko,
				loadTask: async () => true,
				setPageErrorMessage: () => {}
			});
			controller.openTask(task);

			await controller.saveTask();

			expect(saveRequestCount).toBe(0);
			expect(controller.taskDraft).not.toBe(null);
		} finally {
			globalThis.fetch = originalFetch;
			if (originalState === undefined) {
				Reflect.deleteProperty(globalThis, '$state');
			} else {
				Reflect.set(globalThis, '$state', originalState);
			}
			if (originalDerived === undefined) {
				Reflect.deleteProperty(globalThis, '$derived');
			} else {
				Reflect.set(globalThis, '$derived', originalDerived);
			}
		}
	});

	test('recomputes compatibility owner from every participant edit', async () => {
		const originalState = Reflect.get(globalThis, '$state');
		const originalDerived = Reflect.get(globalThis, '$derived');
		Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
		Reflect.set(globalThis, '$derived', <Value>(value: Value): Value => value);
		const { createTasksController } = await import('../../src/routes/task/tasks-controller.svelte');
		const controller = createTasksController();
		const task = taskOf({ ownerID: '', ownerName: '', participantIDs: [], participantNames: [] });

		try {
			controller.sync({
				summary: taskSummary({
					currentUserEmail: 'admin@example.com',
					isAdmin: true,
					members: [
						taskMember({ id: 'admin', name: '관리자', email: 'admin@example.com' }),
						taskMember({ id: 'owner', name: '담당자', email: 'owner@example.com' }),
						taskMember({ id: 'participant', name: '참여자', email: 'participant@example.com' })
					],
					tasks: [task]
				}),
				text: taskText.ko,
				loadTask: async () => true,
				setPageErrorMessage: () => {}
			});
			controller.openTask(task);

			controller.setParticipantIDs(['owner']);
			expect(controller.taskDraft?.ownerID).toBe('owner');
			expect(controller.taskDraft?.ownerName).toBe('담당자');

			controller.setParticipantIDs(['owner', 'participant']);
			expect(controller.taskDraft?.ownerID).toBe('');
			expect(controller.taskDraft?.ownerName).toBe('');

			controller.setParticipantIDs([]);
			expect(controller.taskDraft?.ownerID).toBe('');
			expect(controller.taskDraft?.ownerName).toBe('');
			expect(controller.taskDraft?.participantIDs).toEqual([]);
		} finally {
			if (originalState === undefined) {
				Reflect.deleteProperty(globalThis, '$state');
			} else {
				Reflect.set(globalThis, '$state', originalState);
			}
			if (originalDerived === undefined) {
				Reflect.deleteProperty(globalThis, '$derived');
			} else {
				Reflect.set(globalThis, '$derived', originalDerived);
			}
		}
	});

	test('preserves canonical IDs when edited participants share a display name', async () => {
		const controller = await syncedController([
			taskMember({ id: 'requester', name: '요청자', email: 'requester@example.com' }),
			taskMember({ id: 'target-left', name: '동명이인', email: 'left@example.com' }),
			taskMember({ id: 'target-right', name: '동명이인', email: 'right@example.com' })
		]);
		const task = taskOf({ ownerID: '', ownerName: '', participantIDs: [], participantNames: [] });
		controller.openTask(task);

		controller.setParticipantIDs(['target-left', 'target-right']);

		expect(controller.taskDraft?.participantIDs).toEqual(['target-left', 'target-right']);
		expect(controller.taskDraft?.participantNames).toEqual(['동명이인', '동명이인']);
		expect(controller.taskDraft?.ownerID).toBe('');
	});

	test('creates normal work for the current member without requester provenance', async () => {
		const controller = await syncedController();
		controller.setParticipantFilterIDs(['target']);

		controller.createTask('planned');

		expect(controller.taskDraft?.participantIDs).toEqual(['requester']);
		expect(controller.taskDraft?.ownerID).toBe('requester');
		expect(controller.taskDraft?.requesterID).toBe('');
		expect(controller.taskDraft?.requesterName).toBe('');
	});

	test('creates a request for selected targets without adding the requester', async () => {
		const controller = await syncedController();
		controller.setParticipantFilterIDs(['target']);

		controller.createTask('requested');

		expect(controller.taskDraft?.requesterID).toBe('requester');
		expect(controller.taskDraft?.requesterName).toBe('요청자');
		expect(controller.taskDraft?.participantIDs).toEqual(['target']);
		expect(controller.taskDraft?.participantNames).toEqual(['대상자']);
		expect(controller.taskDraft?.ownerID).toBe('target');
		expect(controller.taskDraft?.ownerName).toBe('대상자');
	});

	test('preserves selected member IDs when request targets share a display name', async () => {
		const controller = await syncedController([
			taskMember({ id: 'requester', name: '요청자', email: 'requester@example.com' }),
			taskMember({ id: 'target-left', name: '동명이인', email: 'left@example.com' }),
			taskMember({ id: 'target-right', name: '동명이인', email: 'right@example.com' })
		]);
		controller.setParticipantFilterIDs(['target-left']);

		controller.createTask('requested');

		expect(controller.taskDraft?.participantIDs).toEqual(['target-left']);
		expect(controller.taskDraft?.ownerID).toBe('target-left');
	});

	test('treats an empty everyone viewing filter as no assignment consent and falls back to requester', async () => {
		const controller = await syncedController();
		controller.setParticipantFilterIDs([]);

		controller.createTask('requested');

		expect(controller.taskDraft?.requesterID).toBe('requester');
		expect(controller.taskDraft?.participantIDs).toEqual(['requester']);
		expect(controller.taskDraft?.ownerID).toBe('requester');
		expect(controller.taskDraft?.participantIDs).not.toContain('target');
	});

	test('does not expose an explicit compatibility owner mutation', async () => {
		const controller = await syncedController();

		expect('setTaskOwnerID' in controller).toBe(false);
	});

	test('creates a child draft with the selected parent relationship', async () => {
		const originalState = Reflect.get(globalThis, '$state');
		const originalDerived = Reflect.get(globalThis, '$derived');
		Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
		Reflect.set(globalThis, '$derived', <Value>(value: Value): Value => value);
		const { createTasksController } = await import('../../src/routes/task/tasks-controller.svelte');
		const controller = createTasksController();

		try {
			controller.sync({
				summary: taskSummary({
					currentUserEmail: 'owner@example.com',
					members: [taskMember({ id: 'owner', email: 'owner@example.com' })]
				}),
				text: taskText.ko,
				loadTask: async () => true,
				setPageErrorMessage: () => {}
			});

			controller.createChildTask('parent-task');

			expect(controller.taskDraft?.parentTaskID).toBe('parent-task');
			expect(controller.editor.isEditingTask).toBe(true);
		} finally {
			if (originalState === undefined) {
				Reflect.deleteProperty(globalThis, '$state');
			} else {
				Reflect.set(globalThis, '$state', originalState);
			}
			if (originalDerived === undefined) {
				Reflect.deleteProperty(globalThis, '$derived');
			} else {
				Reflect.set(globalThis, '$derived', originalDerived);
			}
		}
	});

	test('ignores optimistic task IDs for opening, editing, deleting, and parent actions', async () => {
		const { isOptimisticTaskID } = await import('../../src/routes/task/task-persistence');
		expect(isOptimisticTaskID('optimistic-task-1')).toBe(true);
		expect(isOptimisticTaskID('task-1')).toBe(false);

		const controller = await syncedController();
		const optimisticTask = taskOf({ id: 'optimistic-task-42', ownerID: 'requester', participantIDs: ['requester'], canUpdate: true, canDelete: true });
		expect(controller.canUpdateTask(optimisticTask)).toBe(false);
		expect(controller.canDeleteTask(optimisticTask)).toBe(false);
		expect(controller.isBoardTaskPending(optimisticTask.id)).toBe(true);

		controller.openTask(optimisticTask);
		expect(controller.taskDraft).toBeNull();
		controller.createChildTask(optimisticTask.id);
		expect(controller.taskDraft).toBeNull();
		expect(await controller.setTaskParent(optimisticTask.id, 'task-1')).toBe(false);
		expect(await controller.setTaskParents([optimisticTask.id], 'task-1')).toBe(false);
	});

	test('overlapping optimistic patches roll back independently and preserve in-flight patches across server reloads', async () => {
		const { OptimisticPatchStack } = await import('../../src/routes/task/task-persistence');
		const stack = new OptimisticPatchStack<Task[]>();
		let current: Task[] = [
			taskOf({ id: 'task-a', content: 'A', status: 'planned' }),
			taskOf({ id: 'task-b', content: 'B', status: 'planned' })
		];
		stack.setBase(current);

		let generation = 1;
		const patchA = stack.add(
			(tasks) => tasks.map((t) => (t.id === 'task-a' ? { ...t, status: 'in_progress' } : t)),
			(next) => { current = next; },
			() => generation
		);
		const patchB = stack.add(
			(tasks) => tasks.map((t) => (t.id === 'task-b' ? { ...t, status: 'completed' } : t)),
			(next) => { current = next; },
			() => generation
		);
		expect(current.map((t) => [t.id, t.status])).toEqual([
			['task-a', 'in_progress'],
			['task-b', 'completed']
		]);

		// Rolling back patchA must NOT clobber patchB!
		patchA.rollback();
		expect(current.map((t) => [t.id, t.status])).toEqual([
			['task-a', 'planned'],
			['task-b', 'completed']
		]);

		// Adding a third patch while patchB settles; fresh server reload prunes settled patchB while keeping in-flight patchC!
		generation = 2;
		patchB.settle();
		const patchC = stack.add(
			(tasks) => [{ ...taskOf({ id: 'optimistic-task-99', content: 'New' }) }, ...tasks],
			(next) => { current = next; },
			() => generation
		);
		const reloaded = stack.setBase(
			[
				taskOf({ id: 'task-a', content: 'A', status: 'planned' }),
				taskOf({ id: 'task-b', content: 'B', status: 'completed' })
			],
			{ clearSettled: true, readGeneration: 2 }
		)!;
		expect(reloaded.map((t) => t.id)).toEqual(['optimistic-task-99', 'task-a', 'task-b']);
		patchC.rollback();
		expect(current.map((t) => t.id)).toEqual(['task-a', 'task-b']);
	});
});

async function syncedController(members: TaskMember[] = [
	taskMember({ id: 'requester', name: '요청자', email: 'requester@example.com' }),
	taskMember({ id: 'target', name: '대상자', email: 'target@example.com' })
], currentUserEmail = 'requester@example.com') {
	const originalState = Reflect.get(globalThis, '$state');
	const originalDerived = Reflect.get(globalThis, '$derived');
	Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
	Reflect.set(globalThis, '$derived', <Value>(value: Value): Value => value);
	const { createTasksController } = await import('../../src/routes/task/tasks-controller.svelte');
	const controller = createTasksController();
	controller.sync({
		summary: taskSummary({
			currentUserEmail,
			members
		}),
		text: taskText.ko,
		loadTask: async () => true,
		setPageErrorMessage: () => {}
	});
	if (originalState === undefined) Reflect.deleteProperty(globalThis, '$state');
	else Reflect.set(globalThis, '$state', originalState);
	if (originalDerived === undefined) Reflect.deleteProperty(globalThis, '$derived');
	else Reflect.set(globalThis, '$derived', originalDerived);
	return controller;
}

function taskSummary(overrides: Partial<TaskSummary>): TaskSummary {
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
		tasks: [],
		metrics: {
			totalTasks: 0,
			completedTasks: 0,
			requestedTasks: 0,
			pausedTasks: 0,
			stoppedTasks: 0,
			statusCounts: {},
			businessCounts: {},
			typeCounts: {}
		},
		definitions: {
			categories: [],
			types: [],
			sizes: []
		},
		statusOptions: [],
		currentUserEmail: '',
		currentUserName: '',
		isAdmin: false,
		...overrides
	};
}

function taskMember(overrides: Partial<TaskMember>): TaskMember {
	return {
		id: 'member-1',
		name: '최견본',
		email: 'member1@example.com',
		role: 'member',
		activeTaskCount: 0,
		completeTaskCount: 0,
		...overrides
	};
}

function taskOf(overrides: Partial<Task>): Task {
	return {
		id: 'task-1',
		ownerID: 'owner',
		ownerName: '담당자',
		participantIDs: ['owner'],
		participantNames: ['담당자'],
		business: '',
		type: '기능',
		content: '업무',
		size: 'M',
		status: 'planned',
		weekCode: '26W23',
		...overrides
	};
}
