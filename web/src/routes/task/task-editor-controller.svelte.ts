import { createScopedCache } from '$lib/cache/scoped-cache';
import {
	cloneTask,
	createTaskDraft,
	defaultTaskOwner,
	removeTaskParticipant,
	updateTaskParticipantIDs
} from './task-draft';
import { definitionsFromSummary } from './task-options';
import { deleteTaskDraft, isOptimisticTaskID, loadTaskNote, type OptimisticTaskMutator } from './task-persistence';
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

const cachedNotes = createScopedCache<{ note: string; generation: number }>({ maxEntries: 100 });
const inFlightNotePrefetches = new Map<string, Promise<void>>();

export function clearCachedTaskNotes(): void {
	cachedNotes.clear();
	inFlightNotePrefetches.clear();
}

export function prefetchTaskNote(taskID: string): void {
	if (!taskID || isOptimisticTaskID(taskID)) return;
	const generation = taskSnapshotGeneration();
	if (getCachedTaskNote(taskID, generation) !== undefined) return;
	const flightKey = `${generation}:${taskID}`;
	if (inFlightNotePrefetches.has(flightKey)) return;
	const request = loadTaskNote(taskID, '')
		.then((result) => {
			if (result.status === 'loaded') setCachedTaskNote(taskID, result.note, generation);
		})
		.catch(() => {})
		.finally(() => {
			if (inFlightNotePrefetches.get(flightKey) === request) inFlightNotePrefetches.delete(flightKey);
		});
	inFlightNotePrefetches.set(flightKey, request);
}

function getCachedTaskNote(taskID: string, generation: number): string | undefined {
	const entry = cachedNotes.get(taskID);
	if (!entry || entry.generation !== generation) return undefined;
	return entry.note;
}

function setCachedTaskNote(taskID: string, note: string, generation: number): void {
	if (generation !== taskSnapshotGeneration()) return;
	cachedNotes.set(taskID, { note, generation });
}

subscribeTaskSnapshotInvalidation(clearCachedTaskNotes);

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
		this.isEditingTask = false;
		this.taskErrorMessage = '';
		const generation = taskSnapshotGeneration();
		if (task.note !== undefined) {
			setCachedTaskNote(task.id, task.note, generation);
			return;
		}
		const cached = getCachedTaskNote(task.id, generation);
		if (cached !== undefined) {
			this.taskDraft.note = cached;
			if (this.originalTask) this.originalTask.note = cached;
			return;
		}
		void this.loadNote(task.id, generation);
	};

	private loadNote = async (taskID: string, generation: number): Promise<void> => {
		const inFlight = inFlightNotePrefetches.get(`${generation}:${taskID}`);
		if (inFlight) {
			await inFlight;
			const prefetched = getCachedTaskNote(taskID, generation);
			if (prefetched !== undefined) {
				if (this.taskDraft?.id !== taskID) return;
				this.taskDraft.note = prefetched;
				if (this.originalTask) this.originalTask.note = prefetched;
				return;
			}
		}
		const result = await loadTaskNote(taskID, this.text.task.noteLoadError);
		if (result.status === 'loaded') setCachedTaskNote(taskID, result.note, generation);
		if (this.taskDraft?.id !== taskID) return;
		if (result.status === 'failed') {
			this.taskErrorMessage = result.errorMessage;
			return;
		}
		this.taskDraft.note = result.note;
		if (this.originalTask) this.originalTask.note = result.note;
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
		if (savedID) cachedNotes.delete(savedID);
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
			cachedNotes.delete(task.id);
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
