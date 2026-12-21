import { feelHaptic } from '$lib/native-shell/haptics';
import { isEmbeddedFrame, openDetailWindow } from '$lib/embedded';
import type { TaskBoardMoveRequest } from './task-board-drag';
import { TaskBoardController } from './task-board-controller.svelte';
import { TaskEditorController } from './task-editor-controller.svelte';
import { TaskFiltersController } from './task-filters-controller.svelte';
import { taskBoardParticipantScope, type TaskBoardParticipantScope } from './task-board-participant-scope';
import { taskBusinessColor, taskTypeColor } from './task-definition-colors';
import {
	isOptimisticTaskID,
	OptimisticPatchStack,
	updateTaskDates,
	updateTaskStatus,
	type OptimisticTaskMutator
} from './task-persistence';
import { taskSnapshotGeneration } from './task-snapshot-storage';
import { isTaskStatusCompleted } from './task-status';
import { TaskQuickCreateController } from './task-quick-create-controller.svelte';
import { TaskRelationshipController } from './task-relationship-controller.svelte';
import type { LoadTask } from './task-load-tracker';
import {
	categorySelectOptions,
	definitionsFromSummary,
	taskStatusLabel,
	sizeSelectOptions,
	statusOptionsFromSummary,
	statusSelectOptions,
	typeSelectOptions
} from './task-options';
import {
	canUpdateTask,
	currentTaskMember,
} from './task-workspace-model';
import { taskText } from './text';
import type { TaskSummary, Task } from './task-types';
import type { PageText } from '$lib/i18n/page-text.svelte';

type TaskPageText = PageText<typeof taskText>;

type TasksControllerInput = {
	summary: TaskSummary | null;
	awaitedSummary?: TaskSummary | null;
	text: TaskPageText;
	loadTask: LoadTask;
	setPageErrorMessage: (message: string) => void;
	announceMove?: (message: string) => void;
	announceMoveFailure?: (message: string) => void;
	announceSaveFailure?: (message: string, reopen: () => void) => void;
	relationshipsReady?: boolean;
	applyOptimistic?: OptimisticTaskMutator;
};

export function createTasksController() {
	return new TasksController();
}

class TasksController {
	summary = $state<TaskSummary | null>(null);
	private awaitedSummary = $state<TaskSummary | null>(null);
	text: TaskPageText = taskText.ko;
	board = new TaskBoardController();
	editor = new TaskEditorController();
	filters = new TaskFiltersController();
	quickTask = new TaskQuickCreateController();
	relationships = new TaskRelationshipController();
	pendingStatusTaskID = $state('');

	private loadTask: LoadTask;
	private setPageErrorMessage: (message: string) => void;
	private relationshipsReady = false;
	private onApplyOptimistic?: OptimisticTaskMutator;
	private fallbackOptimistic = new OptimisticPatchStack<TaskSummary>();
	private memberEmailByID = $derived(new Map((this.summary?.members ?? []).map((member) => [member.id, member.email])));

	constructor() {
		this.loadTask = async () => false;
		this.setPageErrorMessage = () => {};
	}

	get taskDraft(): Task | null {
		return this.editor.taskDraft;
	}

	set taskDraft(taskDraft: Task | null) {
		this.editor.taskDraft = taskDraft;
	}

	get taskErrorMessage(): string {
		return this.editor.taskErrorMessage;
	}

	get isDeletingTask(): boolean {
		return this.editor.isDeletingTask;
	}

	sync = (input: TasksControllerInput): void => {
		this.onApplyOptimistic = input.applyOptimistic;
		if (this.onApplyOptimistic) {
			this.fallbackOptimistic.clear();
			this.summary = input.summary;
		} else {
			this.summary = this.fallbackOptimistic.setBase(input.summary, { clearSettled: true, readGeneration: taskSnapshotGeneration() });
		}
		this.awaitedSummary = input.awaitedSummary ?? null;
		if (!this.summary) this.editor.closeEditor();
		this.relationshipsReady = input.relationshipsReady ?? false;
		this.text = input.text;
		this.loadTask = input.loadTask;
		this.setPageErrorMessage = input.setPageErrorMessage;
		this.filters.sync(this.knownSummary());
		this.quickTask.sync({
			summary: this.summary,
			loadTask: this.loadTask,
			failureText: this.text.task.quickAddFailure
		});
		this.board.sync({
			text: this.text,
			loadTask: this.loadTask,
			currentWeek: this.currentWeek,
			getSummary: () => this.summary,
			setSummary: (summary) => {
				this.summary = summary;
			},
			setPageErrorMessage: this.setPageErrorMessage,
			announceMove: input.announceMove,
			announceMoveFailure: input.announceMoveFailure,
			applyOptimistic: this.applyOptimisticTaskChange
		});
		this.editor.sync({
			summary: this.summary,
			text: this.text,
			loadTask: this.loadTask,
			currentWeek: this.currentWeek,
			taskWeek: this.taskWeek,
			setPageErrorMessage: this.setPageErrorMessage,
			announceSaveFailure: input.announceSaveFailure,
			applyOptimistic: this.applyOptimisticTaskChange
		});
		this.relationships.sync({
			loadTask: this.loadTask,
			weekCode: this.currentWeek,
			fallbackMessage: () => this.text.task.relationships.updateError,
			setErrorMessage: (message) => {
				this.editor.taskErrorMessage = message;
				if (message) this.setPageErrorMessage(message);
			}
		});
	};

	private knownSummary = () => this.summary ?? this.awaitedSummary;
	isViewerKnown = () => this.knownSummary() !== null;
	currentWeek = () => this.summary?.week.code ?? '';
	taskWeek = () => this.summary?.currentWeek?.code ?? this.summary?.week.code ?? '';
	members = () => this.summary?.members ?? [];
	tasks = () => this.summary?.tasks ?? [];
	definitions = () => definitionsFromSummary(this.summary);
	statusOptions = (task?: Task | null) => statusOptionsFromSummary(this.summary, task);
	categoryOptions = () => categorySelectOptions(this.definitions(), this.text.report.etcLabel);
	typeOptions = () => typeSelectOptions(this.definitions(), this.text.report.etcLabel);
	sizeOptions = () => sizeSelectOptions(this.definitions());
	statusFilterOptions = () => this.filters.statusOptions(this.summary, this.text, this.statusLabel);
	memberFilterOptions = () => this.filters.memberOptions(this.knownSummary(), this.text);
	categoryFilterOptions = () => this.filters.businessOptions(this.summary, this.text);
	typeFilterOptions = () => this.filters.typeOptions(this.summary, this.text);
	statusSelectOptions = (task?: Task | null) => statusSelectOptions(this.statusOptions(task ?? this.taskDraft), this.statusLabel);
	businessColor = (business: string | null) => taskBusinessColor(business, this.definitions());
	taskTypeColor = (type: string | null) => taskTypeColor(type, this.definitions());
	participantScope = (): TaskBoardParticipantScope => {
		const summary = this.knownSummary();
		return summary ? taskBoardParticipantScope(this.filters.participantFilterIDs, currentTaskMember(summary)?.id) : 'self';
	};
	memberEmail = (memberID: string) => this.memberEmailByID.get(memberID) ?? '';
	currentMemberID = () => currentTaskMember(this.summary)?.id ?? '';

	filteredTasks = () => this.filters.tasks(this.tasks());

	statusLabel = (status: string): string => taskStatusLabel(this.text, status);

	openTask = (task: Task): void => {
		if (isOptimisticTaskID(task.id)) return;
		if (isEmbeddedFrame()) {
			openTaskInNewWindow(task.id);
			return;
		}
		this.editor.openTask(task, this.isBoardTaskPending);
	};

	createTask = (status?: string): void => {
		this.editor.createTask(status, this.filters.participantFilterIDs);
	};

	createChildTask = (parentTaskID: string): void => {
		if (isOptimisticTaskID(parentTaskID)) return;
		this.editor.createTask(undefined, [], parentTaskID);
	};

	setTaskParent = async (taskID: string, parentTaskID?: string): Promise<boolean> => {
		if (isOptimisticTaskID(taskID) || (parentTaskID && isOptimisticTaskID(parentTaskID))) return false;
		const updated = await this.relationships.setParent(taskID, parentTaskID);
		if (updated && this.editor.taskDraft?.id === taskID) {
			this.editor.taskDraft = { ...this.editor.taskDraft, parentTaskID };
		}
		if (updated) this.editor.refreshDetail();
		return updated;
	};

	setTaskParents = (taskIDs: string[], parentTaskID: string): Promise<boolean> =>
		!isOptimisticTaskID(parentTaskID) && !taskIDs.some(isOptimisticTaskID) && this.relationshipsReady
			? this.relationships.setParents(taskIDs, parentTaskID)
			: Promise.resolve(false);


	saveTask = this.editor.saveTask;

	updateTaskStatus = async (task: Task, nextStatus: string): Promise<void> => {
		this.pendingStatusTaskID = task.id;
		this.setPageErrorMessage('');
		const result = await updateTaskStatus({
			task,
			nextStatus,
			canUpdateTask: this.canUpdateTask,
			isTaskPending: this.isBoardTaskPending,
			loadTask: this.loadTask,
			weekCode: this.currentWeek(),
			saveErrorMessage: this.text.task.saveError,
			applyOptimistic: this.applyOptimisticTaskChange
		});
		if (result.status === 'failed') this.setPageErrorMessage(result.errorMessage);
		if (result.status === 'saved' && isTaskStatusCompleted(nextStatus)) feelHaptic('success');
		this.pendingStatusTaskID = '';
	};

	updateOpenTaskStatus = async (nextStatus: string): Promise<void> => {
		const task = this.editor.taskDraft;
		if (!task?.id) return;
		await this.updateTaskStatus(task, nextStatus);
		const recorded = this.tasks().find((candidate) => candidate.id === task.id);
		if (recorded && this.editor.taskDraft?.id === task.id) {
			this.editor.taskDraft = { ...this.editor.taskDraft, status: recorded.status };
		}
	};

	updateTaskDates = async (task: Task, startDate: string, endDate: string): Promise<boolean> => {
		this.setPageErrorMessage('');
		const result = await updateTaskDates({
			task,
			startDate,
			endDate,
			canUpdateTask: this.canUpdateTask,
			loadTask: this.loadTask,
			weekCode: this.currentWeek(),
			saveErrorMessage: this.text.task.saveError,
			applyOptimistic: this.applyOptimisticTaskChange
		});
		if (result.status === 'failed') this.setPageErrorMessage(result.errorMessage);
		return result.status === 'saved';
	};

	private applyOptimisticTaskChange: OptimisticTaskMutator = (transform) => {
		if (this.onApplyOptimistic) return this.onApplyOptimistic(transform);
		return this.fallbackOptimistic.add(
			(current) => {
				const nextTasks = transform(current.tasks);
				const nextWeeklyTasks = current.weeklyTasks ? transform(current.weeklyTasks) : undefined;
				return {
					...current,
					tasks: nextTasks,
					...(nextWeeklyTasks ? { weeklyTasks: nextWeeklyTasks } : {})
				};
			},
			(nextSummary) => {
				this.summary = nextSummary;
			},
			taskSnapshotGeneration
		);
	};

	moveTaskOnBoard = async (request: TaskBoardMoveRequest): Promise<void> => {
		await this.board.moveTaskOnBoard(request);
	};

	isBoardTaskPending = (taskID: string): boolean => this.board.isTaskPending(taskID) || this.editor.isTaskSaving(taskID);

	pendingTaskIDs = (): string[] => [...this.board.pendingTaskIDs, ...this.editor.backgroundSave.savingTaskIDs];

	resetFilters = (): void => {
		this.filters.reset(this.knownSummary());
	};

	setParticipantFilterIDs = (memberIDs: string[]): void => {
		this.filters.setParticipantIDs(memberIDs);
	};

	setParticipantIDs = this.editor.setParticipantIDs;
	removeParticipantID = this.editor.removeParticipantID;
	closeEditor = this.editor.closeEditor;

	canUpdateTask = (task: Task): boolean => !isOptimisticTaskID(task.id) && canUpdateTask(task);
	canDeleteTask = (task: Task): boolean => !isOptimisticTaskID(task.id) && this.editor.canDeleteTask(task);
	canManageTaskAssignment = this.editor.canManageTaskAssignment;
	canRemoveParticipant = this.editor.canRemoveParticipant;
	deleteTask = this.editor.deleteTask;

}

function openTaskInNewWindow(taskID: string): void {
	const url = new URL(window.location.href);
	url.searchParams.set('task', taskID);
	openDetailWindow(url.toString());
}
