import { cloneTask } from './task-draft';
import { saveTaskDraft } from './task-persistence';
import type { LoadTask } from './task-load-tracker';
import type { Task } from './task-types';

export type TaskSaveDraft = {
	task: Task;
	originalTask: Task | undefined;
	childTaskIDs: string[];
};

type TaskBackgroundSaveInput = {
	draft: TaskSaveDraft;
	canUpdateTask: (task: Task) => boolean;
	loadTask: LoadTask;
	weekCode: string;
	saveErrorMessage: string;
	onFailed: (draft: TaskSaveDraft, errorMessage: string) => void;
};

export class TaskBackgroundSave {
	savingTaskIDs = $state<string[]>([]);

	isSaving = (taskID: string): boolean => this.savingTaskIDs.includes(taskID);

	save = async (input: TaskBackgroundSaveInput): Promise<void> => {
		const taskID = input.draft.task.id;
		if (taskID) this.savingTaskIDs = [...this.savingTaskIDs, taskID];
		try {
			const result = await saveTaskDraft({
				task: input.draft.task,
				originalTask: input.draft.originalTask,
				childTaskIDs: input.draft.childTaskIDs,
				canUpdateTask: input.canUpdateTask,
				loadTask: input.loadTask,
				weekCode: input.weekCode,
				saveErrorMessage: input.saveErrorMessage
			});
			if (result.status === 'failed') input.onFailed(input.draft, result.errorMessage);
		} finally {
			if (taskID) this.savingTaskIDs = this.savingTaskIDs.filter((savingTaskID) => savingTaskID !== taskID);
		}
	};
}

export function snapshotTaskSaveDraft(task: Task, originalTask: Task | undefined, childTaskIDs: string[]): TaskSaveDraft {
	return {
		task: cloneTask(task),
		originalTask: originalTask ? cloneTask(originalTask) : undefined,
		childTaskIDs: [...childTaskIDs]
	};
}
