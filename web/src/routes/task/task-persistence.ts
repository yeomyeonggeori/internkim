import { userFacingFailure } from '$lib/user-facing-failure';
import { deleteTask, saveTask, taskDetail } from './task-api';
import type { TaskDetail } from '$lib/task/task-state';
import type { LoadTask } from './task-load-tracker';
import type { Task } from './task-types';

const OPTIMISTIC_TASK_ID_PREFIX = 'optimistic-task-';

export function isOptimisticTaskID(id: string): boolean {
	return id.startsWith(OPTIMISTIC_TASK_ID_PREFIX);
}

export type OptimisticTaskHandle = {
	rollback: () => void;
	settle: () => void;
};

export type OptimisticTaskMutator = (transform: (tasks: Task[]) => Task[]) => OptimisticTaskHandle;

type OptimisticPatch<State> = {
	id: number;
	apply: (state: State) => State;
	settled: boolean;
	settledAtGeneration?: number;
};

export class OptimisticPatchStack<State> {
	private base: State | null = null;
	private patches: OptimisticPatch<State>[] = [];
	private nextID = 0;

	setBase(
		nextBase: State | null,
		options: { clearSettled?: boolean; clearAll?: boolean; readGeneration?: number } = {}
	): State | null {
		this.base = nextBase;
		if (!nextBase || options.clearAll) {
			this.patches = [];
			return nextBase;
		}
		if (options.clearSettled) {
			const readGeneration = options.readGeneration;
			this.patches = this.patches.filter(
				(patch) =>
					!patch.settled ||
					(readGeneration !== undefined &&
						patch.settledAtGeneration !== undefined &&
						readGeneration < patch.settledAtGeneration)
			);
		}
		return this.recompute();
	}

	add(
		apply: (state: State) => State,
		onChange: (nextState: State) => void,
		getGeneration: () => number = () => 0
	): OptimisticTaskHandle {
		if (!this.base) return { rollback: () => {}, settle: () => {} };
		const id = ++this.nextID;
		this.patches.push({ id, apply, settled: false });
		const applied = this.recompute();
		if (applied) onChange(applied);
		return {
			rollback: () => {
				const before = this.patches.length;
				this.patches = this.patches.filter((patch) => patch.id !== id);
				if (this.patches.length === before || !this.base) return;
				const recomputed = this.recompute();
				if (recomputed) onChange(recomputed);
			},
			settle: () => {
				const patch = this.patches.find((candidate) => candidate.id === id);
				if (!patch) return;
				patch.settled = true;
				patch.settledAtGeneration = getGeneration();
			}
		};
	}

	recompute(): State | null {
		if (!this.base) return null;
		let current: State = this.base;
		for (const patch of this.patches) {
			current = patch.apply(current);
		}
		return current;
	}

	clear(): void {
		this.base = null;
		this.patches = [];
	}
}

type TaskSaveResult =
	| { status: 'ignored' }
	| { status: 'saved' }
	| { status: 'failed'; errorMessage: string };

type TaskDeleteResult =
	| { status: 'ignored' }
	| { status: 'deleted' }
	| { status: 'failed'; errorMessage: string };

type TaskStatusResult =
	| { status: 'ignored' }
	| { status: 'saved' }
	| { status: 'failed'; errorMessage: string };

type TaskDetailResult =
	| { status: 'loaded'; detail: TaskDetail }
	| { status: 'failed'; errorMessage: string };

type SaveTaskDraftInput = {
	task: Task | null;
	originalTask?: Task;
	childTaskIDs?: string[];
	canUpdateTask: (task: Task) => boolean;
	loadTask: LoadTask;
	weekCode: string;
	saveErrorMessage: string;
	applyOptimistic?: OptimisticTaskMutator;
};

type DeleteTaskInput = {
	task: Task;
	canDeleteTask: (task: Task) => boolean;
	loadTask: LoadTask;
	weekCode: string;
	deleteErrorMessage: string;
	applyOptimistic?: OptimisticTaskMutator;
};

type UpdateTaskStatusInput = {
	task: Task;
	nextStatus: string;
	canUpdateTask: (task: Task) => boolean;
	isTaskPending: (taskID: string) => boolean;
	loadTask: LoadTask;
	weekCode: string;
	saveErrorMessage: string;
	applyOptimistic?: OptimisticTaskMutator;
};

let optimisticSequence = 0;

export async function saveTaskDraft(input: SaveTaskDraftInput): Promise<TaskSaveResult> {
	if (!input.task || isOptimisticTaskID(input.task.id) || !input.canUpdateTask(input.task)) return { status: 'ignored' };
	const draft = input.task;
	const childSet = input.childTaskIDs?.length ? new Set(input.childTaskIDs) : null;
	const optimistic = input.applyOptimistic?.((tasks) => {
		if (draft.id) {
			return tasks.map((candidate) => {
				if (candidate.id === draft.id) return { ...candidate, ...draft };
				if (childSet?.has(candidate.id)) return { ...candidate, parentTaskID: draft.id };
				return candidate;
			});
		}
		const optimisticID = `${OPTIMISTIC_TASK_ID_PREFIX}${++optimisticSequence}`;
		return [{ ...draft, id: optimisticID }, ...tasks];
	});
	try {
		await saveTask(draft, input.originalTask, input.childTaskIDs);
		optimistic?.settle();
	} catch (error) {
		optimistic?.rollback();
		return { status: 'failed', errorMessage: errorMessageFrom(error, input.saveErrorMessage) };
	}
	await input.loadTask(input.weekCode);
	return { status: 'saved' };
}

export async function loadTaskDetail(taskID: string, loadErrorMessage: string): Promise<TaskDetailResult> {
	try {
		return { status: 'loaded', detail: await taskDetail(taskID) };
	} catch (error) {
		return { status: 'failed', errorMessage: errorMessageFrom(error, loadErrorMessage) };
	}
}

export async function deleteTaskDraft(input: DeleteTaskInput): Promise<TaskDeleteResult> {
	if (!input.task.id || isOptimisticTaskID(input.task.id) || !input.canDeleteTask(input.task)) return { status: 'ignored' };
	const taskID = input.task.id;
	const optimistic = input.applyOptimistic?.((tasks) => tasks.filter((candidate) => candidate.id !== taskID));
	try {
		await deleteTask(taskID);
		optimistic?.settle();
		void input.loadTask(input.weekCode);
		return { status: 'deleted' };
	} catch (error) {
		optimistic?.rollback();
		return { status: 'failed', errorMessage: errorMessageFrom(error, input.deleteErrorMessage) };
	}
}

export async function updateTaskStatus(input: UpdateTaskStatusInput): Promise<TaskStatusResult> {
	if (!input.task.id || isOptimisticTaskID(input.task.id) || input.nextStatus === input.task.status) return { status: 'ignored' };
	if (!input.canUpdateTask(input.task)) return { status: 'ignored' };
	if (input.isTaskPending(input.task.id)) return { status: 'ignored' };
	const taskID = input.task.id;
	const optimistic = input.applyOptimistic?.((tasks) =>
		tasks.map((candidate) => (candidate.id === taskID ? { ...candidate, status: input.nextStatus } : candidate))
	);
	try {
		await saveTask({ ...input.task, status: input.nextStatus }, input.task);
		optimistic?.settle();
		void input.loadTask(input.weekCode);
		return { status: 'saved' };
	} catch (error) {
		optimistic?.rollback();
		return { status: 'failed', errorMessage: errorMessageFrom(error, input.saveErrorMessage) };
	}
}

type UpdateTaskDatesInput = {
	task: Task;
	startDate: string;
	endDate: string;
	canUpdateTask: (task: Task) => boolean;
	loadTask: LoadTask;
	weekCode: string;
	saveErrorMessage: string;
	applyOptimistic?: OptimisticTaskMutator;
};

export async function updateTaskDates(input: UpdateTaskDatesInput): Promise<TaskStatusResult> {
	if (!input.task.id || isOptimisticTaskID(input.task.id) || !input.canUpdateTask(input.task)) return { status: 'ignored' };
	if (input.startDate === input.task.startDate && input.endDate === input.task.endDate) return { status: 'ignored' };
	const taskID = input.task.id;
	const optimistic = input.applyOptimistic?.((tasks) =>
		tasks.map((candidate) =>
			candidate.id === taskID ? { ...candidate, startDate: input.startDate, endDate: input.endDate } : candidate
		)
	);
	try {
		await saveTask({ ...input.task, startDate: input.startDate, endDate: input.endDate }, input.task);
		optimistic?.settle();
		void input.loadTask(input.weekCode);
		return { status: 'saved' };
	} catch (error) {
		optimistic?.rollback();
		return { status: 'failed', errorMessage: errorMessageFrom(error, input.saveErrorMessage) };
	}
}

function errorMessageFrom(error: unknown, fallbackMessage: string): string {
	return userFacingFailure('task request failed', error, { failed: fallbackMessage });
}
