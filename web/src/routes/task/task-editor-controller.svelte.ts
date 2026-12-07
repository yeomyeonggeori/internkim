import { createScopedCache } from '$lib/cache/scoped-cache';
import {
	cloneTask,
	createTaskDraft,
	defaultTaskOwner,
	removeTaskParticipant,
	updateTaskParticipantIDs
} from './task-draft';
import { definitionsFromSummary } from './task-options';
import { deleteTaskDraft, isOptimisticTaskID, loadTaskDetail, type OptimisticTaskMutator } from './task-persistence';
import type { TaskDetail } from '$lib/task/task-state';
import { snapshotTaskSaveDraft, TaskBackgroundSave, type TaskSaveDraft } from './task-background-save.svelte';
import type { LoadTask } from './task-load-tracker';
import { subscribeTaskSnapshotInvalidation, taskSnapshotGeneration } from './task-snapshot-storage';
import {
	canDeleteTask,
	canRemoveTaskParticipant,
	canUpdateTask,
	currentTaskMember
} from './task-workspace-model';
import { taskText } from './text';
import type { TaskMember, TaskSummary, Task } from './task-types';
import type { PageText } from '$lib/i18n/page-text.svelte';

type TaskPageText = PageText<typeof taskText>;

const cachedDetails = createScopedCache<{ detail: TaskDetail; generation: number }>({ maxEntries: 100 });
const inFlightDetailPrefetches = new Map<string, Promise<void>>();

export function clearCachedTaskDetails(): void {
	cachedDetails.clear();
	inFlightDetailPrefetches.clear();
}

export function prefetchTaskDetail(taskID: string): void {
	if (!taskID || isOptimisticTaskID(taskID)) return;
	const generation = taskSnapshotGeneration();
	if (getCachedTaskDetail(taskID, generation) !== undefined) return;
	const flightKey = `${generation}:${taskID}`;
	if (inFlightDetailPrefetches.has(flightKey)) return;
	const request = loadTaskDetail(taskID, '')
		.then((result) => {
			if (result.status === 'loaded') setCachedTaskDetail(taskID, result.detail, generation);
		})
		.catch(() => {})
		.finally(() => {
			if (inFlightDetailPrefetches.get(flightKey) === request) inFlightDetailPrefetches.delete(flightKey);
		});
	inFlightDetailPrefetches.set(flightKey, request);
}

function getCachedTaskDetail(taskID: string, generation: number): TaskDetail | undefined {
	const entry = cachedDetails.get(taskID);
	if (!entry || entry.generation !== generation) return undefined;
	return entry.detail;
}

function setCachedTaskDetail(taskID: string, detail: TaskDetail, generation: number): void {
	if (generation !== taskSnapshotGeneration()) return;
	cachedDetails.set(taskID, { detail, generation });
}

subscribeTaskSnapshotInvalidation(clearCachedTaskDetails);

type TaskEditorControllerInput = {
	summary: TaskSummary | null;
	text: TaskPageText;
	loadTask: LoadTask;
	currentWeek: () => string;
	taskWeek: () => string;
	setPageErrorMessage: (message: string) => void;
	announceSaveFailure?: (message: string, reopen: () => void) => void;
	applyOptimistic?: OptimisticTaskMutator;
};

export class TaskEditorController {
	taskDraft = $state<Task | null>(null);
	draftChildTaskIDs = $state<string[]>([]);
	relatedTasks = $state<Task[] | null | undefined>(undefined);
	private originalTask: Task | undefined;
	isEditingTask = $state(false);
	taskErrorMessage = $state('');
	isDeletingTask = $state(false);
	backgroundSave = new TaskBackgroundSave();

	private summary = $state<TaskSummary | null>(null);
	private text: TaskPageText = taskText.ko;
	private loadTask: LoadTask;
	private currentWeek: () => string;
	private taskWeek: () => string;
	private setPageErrorMessage: (message: string) => void;
	private announceSaveFailure: (message: string, reopen: () => void) => void;
	private applyOptimistic?: OptimisticTaskMutator;

	constructor() {
		this.loadTask = async () => false;
		this.currentWeek = () => '';
		this.taskWeek = () => '';
		this.setPageErrorMessage = () => {};
		this.announceSaveFailure = () => {};
	}

	sync = (input: TaskEditorControllerInput): void => {
		this.summary = input.summary;
		this.text = input.text;
		this.loadTask = input.loadTask;
		this.currentWeek = input.currentWeek;
		this.taskWeek = input.taskWeek;
		this.setPageErrorMessage = input.setPageErrorMessage;
		this.announceSaveFailure = input.announceSaveFailure ?? input.setPageErrorMessage;
		this.applyOptimistic = input.applyOptimistic;
	};

	openTask = (task: Task, isTaskPending: (taskID: string) => boolean): void => {
		if (isOptimisticTaskID(task.id) || isTaskPending(task.id)) return;
		this.taskDraft = cloneTask(task);
		this.draftChildTaskIDs = [];
		this.originalTask = cloneTask(task);
		this.relatedTasks = undefined;
		this.isEditingTask = false;
		this.taskErrorMessage = '';
		const generation = taskSnapshotGeneration();
		const cached = getCachedTaskDetail(task.id, generation);
		if (cached) {
			this.applyDetail(task.id, cached);
			return;
		}
		void this.loadDetail(task.id, generation);
	};

	refreshDetail = (): void => {
		const taskID = this.taskDraft?.id;
		if (!taskID || this.isEditingTask) return;
		void this.loadDetail(taskID, taskSnapshotGeneration());
	};

	private applyDetail = (taskID: string, detail: TaskDetail): void => {
		if (this.taskDraft?.id !== taskID) return;
		this.relatedTasks = detail.relatives;
		if (this.taskDraft.note !== undefined) return;
		this.taskDraft.note = detail.note;
		if (this.originalTask) this.originalTask.note = detail.note;
	};

	private loadDetail = async (taskID: string, generation: number): Promise<void> => {
		const inFlight = inFlightDetailPrefetches.get(`${generation}:${taskID}`);
		if (inFlight) await inFlight;
		const prefetched = getCachedTaskDetail(taskID, generation);
		if (prefetched) {
			this.applyDetail(taskID, prefetched);
			return;
		}
		const result = await loadTaskDetail(taskID, this.text.task.noteLoadError);
		if (result.status === 'failed') {
			if (this.taskDraft?.id !== taskID) return;
			this.taskErrorMessage = result.errorMessage;
			this.relatedTasks = null;
			return;
		}
		setCachedTaskDetail(taskID, result.detail, generation);
		this.applyDetail(taskID, result.detail);
	};

	startEditingTask = (): void => {
		if (!this.taskDraft || !this.canUpdateTask(this.taskDraft)) return;
		this.isEditingTask = true;
	};

	createTask = (status?: string, targetParticipantIDs: string[] = [], parentTaskID?: string): void => {
		const owner = this.defaultTaskOwner();
		if (!owner || !this.summary) return;
		this.taskDraft = createTaskDraft(owner, definitionsFromSummary(this.summary), this.taskWeek());
		this.draftChildTaskIDs = [];
		this.relatedTasks = undefined;
		this.originalTask = undefined;
		this.isEditingTask = true;
		if (typeof status === 'string' && status) this.taskDraft.status = status;
		const isRequest = status === 'requested';
		this.taskDraft.requesterID = isRequest ? owner.id : '';
		this.taskDraft.requesterName = isRequest ? owner.name : '';
		if (isRequest) {
			const targetIDs = targetParticipantIDs.length > 0 ? targetParticipantIDs : [owner.id];
			this.taskDraft = updateTaskParticipantIDs(this.taskDraft, this.members(), targetIDs);
		}
		this.taskDraft.parentTaskID = parentTaskID;
		this.taskErrorMessage = '';
	};

	saveTask = async (): Promise<void> => {
		if (!this.taskDraft || !this.canUpdateTask(this.taskDraft)) return;
		const savedID = this.taskDraft.id;
		const draft = snapshotTaskSaveDraft(this.taskDraft, this.originalTask, this.draftChildTaskIDs);
		if (savedID) cachedDetails.delete(savedID);
		this.closeEditor();
		await this.backgroundSave.save({
			draft,
			canUpdateTask: this.canUpdateTask,
			loadTask: this.loadTask,
			weekCode: this.currentWeek(),
			saveErrorMessage: this.text.task.saveError,
			onFailed: (failedDraft, errorMessage) => {
				this.announceSaveFailure(errorMessage, () => this.reopenFailedDraft(failedDraft, errorMessage));
			}
		});
	};

	private reopenFailedDraft = (draft: TaskSaveDraft, errorMessage: string): void => {
		const reopened = snapshotTaskSaveDraft(draft.task, draft.originalTask, draft.childTaskIDs);
		this.taskDraft = reopened.task;
		this.originalTask = reopened.originalTask;
		this.draftChildTaskIDs = reopened.childTaskIDs;
		this.isEditingTask = true;
		this.taskErrorMessage = errorMessage;
	};

	isTaskSaving = (taskID: string): boolean => this.backgroundSave.isSaving(taskID);

	deleteTask = async (task: Task): Promise<void> => {
		this.isDeletingTask = true;
		this.taskErrorMessage = '';
		const result = await deleteTaskDraft({
			task,
			canDeleteTask: this.canDeleteTask,
			loadTask: this.loadTask,
			weekCode: this.currentWeek(),
			deleteErrorMessage: this.text.task.deleteError,
			applyOptimistic: this.applyOptimistic
		});
		if (result.status === 'deleted') {
			cachedDetails.delete(task.id);
			this.taskDraft = null;
		}
		if (result.status === 'failed') {
			this.taskErrorMessage = result.errorMessage;
			this.setPageErrorMessage(result.errorMessage);
		}
		this.isDeletingTask = false;
	};

	setParticipantIDs = (memberIDs: string[]): void => {
		if (!this.taskDraft || !this.summary?.peopleReady) return;
		this.taskDraft = updateTaskParticipantIDs(this.taskDraft, this.members(), memberIDs);
	};

	removeParticipantID = (memberID: string): void => {
		if (!this.taskDraft || !this.summary?.peopleReady || !this.canRemoveParticipant(this.taskDraft, memberID)) return;
		this.taskDraft = removeTaskParticipant(this.taskDraft, memberID);
	};

	closeEditor = (): void => {
		this.taskDraft = null;
		this.isEditingTask = false;
	};

	isOwnTask = (task: Task): boolean => currentTaskMember(this.summary)?.id === task.ownerID;
	canUpdateTask = (task: Task): boolean => canUpdateTask(task);
	canDeleteTask = (task: Task): boolean => canDeleteTask(task);
	canManageTaskAssignment = (task: Task): boolean => Boolean(this.summary?.peopleReady) && canUpdateTask(task);
	canRemoveParticipant = (task: Task, memberID: string): boolean => canRemoveTaskParticipant(task, memberID);

	private members(): TaskMember[] {
		return this.summary?.members ?? [];
	}

	private defaultTaskOwner(): TaskMember | undefined {
		return defaultTaskOwner(this.members(), this.summary?.currentUserEmail ?? '', '');
	}
}
