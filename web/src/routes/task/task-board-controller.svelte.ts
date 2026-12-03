import { feelHaptic } from '$lib/native-shell/haptics';
import { createTaskBoardMove, type TaskBoardMoveRequest } from './task-board-drag';
import { saveTaskBoardMove } from './task-board-save';
import type { LoadTask } from './task-load-tracker';
import { isOptimisticTaskID, type OptimisticTaskMutator } from './task-persistence';
import { isTaskStatusCompleted, isTaskStatusRequested } from './task-status';
import { buildTaskChildProgressByParent } from './task-relationships';
import { canUpdateTask } from './task-workspace-model';
import { taskText } from './text';
import type { Task, TaskSummary } from './task-types';
import type { PageText } from '$lib/i18n/page-text.svelte';

type TaskPageText = PageText<typeof taskText>;

export type ChildCompletionChoice = 'with_children' | 'alone' | 'cancelled';

export type ChildCompletionQuestion = {
	taskTitle: string;
	unfinishedChildren: number;
	answer: (choice: ChildCompletionChoice) => void;
};

type TaskBoardControllerInput = {
	text: TaskPageText;
	loadTask: LoadTask;
	currentWeek: () => string;
	getSummary: () => TaskSummary | null;
	setSummary: (summary: TaskSummary) => void;
	setPageErrorMessage: (message: string) => void;
	announceMove?: (message: string) => void;
	announceMoveFailure?: (message: string) => void;
	applyOptimistic?: OptimisticTaskMutator;
};

export class TaskBoardController {
	pendingTaskIDs = $state<string[]>([]);
	childCompletionQuestion = $state<ChildCompletionQuestion | null>(null);

	private pendingCounts = new Map<string, number>();
	private text: TaskPageText = taskText.ko;
	private loadTask: LoadTask;
	private currentWeek: () => string;
	private getSummary: () => TaskSummary | null;
	private setSummary: (summary: TaskSummary) => void;
	private setPageErrorMessage: (message: string) => void;
	private announceMove: (message: string) => void = () => {};
	private announceMoveFailure: (message: string) => void = () => {};
	private applyOptimistic?: OptimisticTaskMutator;

	constructor() {
		this.loadTask = async () => false;
		this.currentWeek = () => '';
		this.getSummary = () => null;
		this.setSummary = () => {};
		this.setPageErrorMessage = () => {};
	}

	sync = (input: TaskBoardControllerInput): void => {
		this.text = input.text;
		this.loadTask = input.loadTask;
		this.currentWeek = input.currentWeek;
		this.getSummary = input.getSummary;
		this.setSummary = input.setSummary;
		this.setPageErrorMessage = input.setPageErrorMessage;
		this.announceMove = input.announceMove ?? (() => {});
		this.announceMoveFailure = input.announceMoveFailure ?? this.setPageErrorMessage;
		this.applyOptimistic = input.applyOptimistic;
	};

	private acquirePending(ids: string[]): void {
		for (const id of ids) {
			this.pendingCounts.set(id, (this.pendingCounts.get(id) ?? 0) + 1);
		}
		this.pendingTaskIDs = [...this.pendingCounts.keys()];
	}

	private releasePending(ids: string[]): void {
		for (const id of ids) {
			const remaining = (this.pendingCounts.get(id) ?? 0) - 1;
			if (remaining <= 0) this.pendingCounts.delete(id);
			else this.pendingCounts.set(id, remaining);
		}
		this.pendingTaskIDs = [...this.pendingCounts.keys()];
	}

	moveTaskOnBoard = async (request: TaskBoardMoveRequest): Promise<void> => {
		const asked = this.getSummary();
		if (!asked || isOptimisticTaskID(request.taskID) || this.pendingCounts.has(request.taskID) || this.childCompletionQuestion) return;
		const askedTask = asked.tasks.find((candidate) => candidate.id === request.taskID);
		if (!askedTask || !canUpdateTask(askedTask)) return;
		if (isTaskStatusRequested(request.targetStatus) && !askedTask.requesterID) {
			this.announceMoveFailure(this.text.task.requestNeedsRequester);
			return;
		}
		const completeChildren = await this.whetherChildrenComplete(askedTask, request.targetStatus, asked);
		if (completeChildren === null) return;

		const summary = this.getSummary();
		if (!summary || isOptimisticTaskID(request.taskID) || this.pendingCounts.has(request.taskID)) return;
		const task = summary.tasks.find((candidate) => candidate.id === request.taskID);
		if (!task) return;
		const move = createTaskBoardMove(summary.tasks, request);
		if (!move) return;

		const movedIDs = move.updates.map((candidate) => candidate.id);
		if (movedIDs.some((id) => this.pendingCounts.has(id) || isOptimisticTaskID(id))) return;

		const movedIDSet = new Set(movedIDs);
		const previousByID = new Map<string, Task>();
		for (const candidate of summary.tasks) {
			if (movedIDSet.has(candidate.id)) previousByID.set(candidate.id, candidate);
		}
		const movedByID = new Map(move.updates.map((candidate) => [candidate.id, candidate]));
		const week = this.currentWeek();
		this.acquirePending(movedIDs);
		this.setPageErrorMessage('');
		const optimistic = this.applyOptimistic?.((tasks) =>
			tasks.map((candidate) => movedByID.get(candidate.id) ?? candidate)
		);
		if (!optimistic) {
			this.setSummary({ ...summary, tasks: move.tasks });
		}

		try {
			const saveResult = await saveTaskBoardMove({
				request: { ...request, completeChildren },
				week,
				currentWeek: this.currentWeek,
				loadTask: this.loadTask,
				setPageErrorMessage: (message) => {
					if (message) this.announceMoveFailure(message);
				},
				saveErrorMessage: this.text.task.saveError,
				loadErrorMessage: this.text.loadError,
				onSaved: () => optimistic?.settle()
			});
			if (saveResult === 'failed') {
				if (optimistic) {
					optimistic.rollback();
				} else if (this.currentWeek() === week) {
					const latest = this.getSummary();
					if (latest) {
						this.setSummary({
							...latest,
							tasks: latest.tasks.map((candidate) => previousByID.get(candidate.id) ?? candidate)
						});
					}
				}
			}
			if (saveResult !== 'failed') {
				optimistic?.settle();
				if (isTaskStatusCompleted(request.targetStatus)) feelHaptic('success');
				const statusLabels: Record<string, string> = this.text.status;
				this.announceMove(`${task.content} → ${statusLabels[request.targetStatus] ?? request.targetStatus}`);
			}
			if (saveResult === 'saved_with_reload_error' && !optimistic && this.currentWeek() === week) {
				const latest = this.getSummary();
				if (latest) {
					this.setSummary({
						...latest,
						tasks: latest.tasks.map((candidate) => movedByID.get(candidate.id) ?? candidate)
					});
				}
			}
		} finally {
			this.releasePending(movedIDs);
		}
	};

	isTaskPending = (taskID: string): boolean => this.pendingCounts.has(taskID) || isOptimisticTaskID(taskID);

	private async whetherChildrenComplete(task: Task, targetStatus: string, summary: TaskSummary): Promise<boolean | null> {
		if (!isTaskStatusCompleted(targetStatus)) return false;
		const unfinishedChildren = unfinishedChildrenOf(task, summary);
		if (unfinishedChildren === 0) return false;
		const choice = await new Promise<ChildCompletionChoice>((answer) => {
			this.childCompletionQuestion = { taskTitle: task.content, unfinishedChildren, answer };
		});
		this.childCompletionQuestion = null;
		if (choice === 'cancelled') return null;
		return choice === 'with_children';
	}
}

function unfinishedChildrenOf(task: Task, summary: TaskSummary): number {
	const progress = summary.childProgressByParent?.[task.id] ?? buildTaskChildProgressByParent(summary.tasks).get(task.id);
	return progress ? progress.total - progress.completed : 0;
}
