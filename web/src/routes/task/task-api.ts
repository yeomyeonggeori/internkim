import type { TaskDefinitions, TaskState, TaskSummary, Task, TaskWeeklySummary } from './task-types';
import type { TaskBoardMoveRequest } from './task-board-drag';
import {
	forgetTaskStateRead,
	moveTask,
	removeTask,
	saveTask as saveTaskOnRecord,
	saveTaskVocabulary,
	taskDetail,
	taskState,
	taskStatePreviewOf,
	taskWeeklySummaryOf,
	updateTaskParent as setTaskParentOnRecord,
	updateTaskParents as setTaskParentsOnRecord
} from '$lib/task/task-state';
import { windowCarriesStandingScores, type TaskWindow } from '$lib/task/task-window';
import type { LabelRenames } from '$lib/task/task-vocabulary';

export const taskStateDependency = 'app:task-state';

type TaskViewer = Parameters<typeof taskStatePreviewOf>[1];

export function fetchTaskState(scope?: string, window: TaskWindow = { kind: 'history' }): Promise<TaskState> {
	return taskState(scope, window);
}

export { taskWeeklySummaryOf, forgetTaskStateRead, taskDetail };

export function mergeTaskSummary(state: TaskState, weeklySummary: TaskWeeklySummary): TaskSummary {
	return {
		window: state.window,
		peopleReady: state.peopleReady,
		childProgressByParent: state.childProgressByParent,
		week: weeklySummary.week,
		currentWeek: state.currentWeek ?? weeklySummary.currentWeek,
		members: state.members,
		tasks: state.tasks,
		weeklyTasks: weeklySummary.weeklyTasks,
		metrics: {
			...weeklySummary.metrics,
			...(windowCarriesStandingScores(state.window) ? {
				memberScores: state.metrics.memberScores ?? {},
				memberScoreDetails: state.metrics.memberScoreDetails ?? {},
				totalScore: state.metrics.totalScore ?? 0
			} : {})
		},
		definitions: state.definitions,
		report: weeklySummary.report,
		statusOptions: state.statusOptions,
		currentUserEmail: state.currentUserEmail,
		currentUserName: state.currentUserName,
		isAdmin: state.isAdmin
	};
}

export function awaitedTaskSummary(viewer: TaskViewer, window: TaskWindow, weekCode: string): TaskSummary {
	const nothingListed = { scope: 'all', count: 0, tasks: [], registeredLabels: { businesses: [], types: [], sizes: [], statuses: [] } };
	const state = taskStatePreviewOf(nothingListed, viewer, window);
	return mergeTaskSummary(state, taskWeeklySummaryOf(state, weekCode));
}

export function saveTask(
	task: Task,
	originalTask?: Task,
	childTaskIDs: string[] = []
): Promise<void> {
	return saveTaskOnRecord(task, originalTask, childTaskIDs);
}

export function moveTaskOnBoard(request: TaskBoardMoveRequest): Promise<void> {
	return moveTask(request.taskID, request.targetStatus, request.completeChildren);
}

export function deleteTask(taskID: string): Promise<void> {
	return removeTask(taskID);
}

export function updateTaskParent(taskID: string, parentTaskID: string | undefined): Promise<void> {
	return setTaskParentOnRecord(taskID, parentTaskID ?? null);
}

export async function updateTaskParents(taskIDs: string[], parentTaskID: string): Promise<void> {
	if (taskIDs.length === 0) return;
	return setTaskParentsOnRecord(taskIDs, parentTaskID);
}

export function saveTaskDefinitions(
	definitions: Omit<TaskDefinitions, 'sizes'>,
	fallbackMessage: string,
	inUseMessage: string,
	renames?: LabelRenames
): Promise<void> {
	return saveTaskVocabulary(definitions, { failure: fallbackMessage, inUse: inUseMessage }, renames);
}
