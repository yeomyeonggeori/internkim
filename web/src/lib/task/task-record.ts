import { invokeTool } from '$lib/public-api-call';
import { everyPageOf } from '$lib/record/every-page';
import { markTaskSnapshotStale } from '../../routes/task/task-snapshot-storage';
import type { TaskChildProgress } from '../../routes/task/task-relationships';
import type { TaskReport } from './task-report-contract';
import { taskWindowToolCall, type TaskWindow } from './task-window';

export type RecordLabel = { name: string; color?: string };

export type WrittenRecordLabel = RecordLabel & { renamedFrom?: string };

export type RecordTaskLabels = {
	businesses: RecordLabel[];
	types: RecordLabel[];
	sizes: string[];
	statuses: string[];
	etcBusinessColor?: string;
	etcTypeColor?: string;
};

export type RecordTask = {
	taskID: string;
	parentTaskID?: string;
	requesterID?: string;
	requesterName?: string;
	createdAt?: string;
	ownerID?: string;
	ownerName?: string;
	participantIDs?: string[];
	participantNames?: string[];
	business?: string;
	type?: string;
	content?: string;
	note?: string;
	size?: string;
	status?: string;
	startDate?: string;
	endDate?: string;
	weekCode?: string;
	canDelete?: boolean;
	canUpdate?: boolean;
};

export type RecordTaskRelationship = {
	taskID: string;
	parent?: RecordTask;
	children: RecordTask[];
};

export type RecordTaskList = {
	scope: string;
	count: number;
	tasks: RecordTask[];
	registeredLabels: RecordTaskLabels;
	childProgress?: (TaskChildProgress & { parentTaskID: string })[];
};

export type RecordTaskReport = TaskReport & { registeredLabels: RecordTaskLabels };

export type RecordTaskWindow = RecordTaskList & { report?: RecordTaskReport };

export type WrittenTask = {
	title: string;
	note?: string;
	status: string;
	business?: string;
	type?: string;
	startsAt: string;
	endsAt: string;
	participantPersonHints: string[];
	size?: string;
};

type RecordTaskListPage = RecordTaskList & { nextCursor?: string };

export async function readTaskWindow(window: TaskWindow): Promise<RecordTaskWindow> {
	if (window.kind === 'report') return windowOfReport(await readTaskReport(window.weekStartISO));
	const call = taskWindowToolCall(window);
	return taskListOfPages(await everyPageOf<RecordTaskListPage>(call.name, call.input));
}

function readTaskReport(weekStartISO: string): Promise<RecordTaskReport> {
	return invokeTool<RecordTaskReport>('task_report_get', { date: weekStartISO });
}

function windowOfReport(report: RecordTaskReport): RecordTaskWindow {
	return { scope: 'all', count: 0, tasks: [], registeredLabels: report.registeredLabels, report };
}

function taskListOfPages(pages: RecordTaskListPage[]): RecordTaskList {
	const { nextCursor: _lastCursor, ...first } = pages[0];
	const tasks = pages.flatMap((page) => page.tasks);
	const childProgress = pages.flatMap((page) => page.childProgress ?? []);
	return { ...first, count: tasks.length, tasks, ...(first.childProgress ? { childProgress } : {}) };
}

export function readTask(taskID: string): Promise<RecordTask> {
	return invokeTool<RecordTask>('task_get', { taskHint: taskID });
}

export function readTaskRelationship(taskID: string): Promise<RecordTaskRelationship> {
	return invokeTool<RecordTaskRelationship>('task_relationship_get', { taskHint: taskID });
}

export function addTask(written: WrittenTask & { parentTaskHint?: string; childTaskHints?: string[] }): Promise<RecordTask> {
	markTaskSnapshotStale();
	return invokeTool<RecordTask>('task_add', written).then(afterTaskWrite);
}

export function updateTask(taskID: string, written: Partial<WrittenTask> & { completeChildren?: boolean }): Promise<RecordTask> {
	markTaskSnapshotStale();
	return invokeTool<RecordTask>('task_update', { taskHint: taskID, ...written }).then(afterTaskWrite);
}

export function deleteTask(taskID: string): Promise<{ taskID: string; deleted: true }> {
	markTaskSnapshotStale();
	return invokeTool<{ taskID: string; deleted: true }>('task_delete', { taskHint: taskID }).then(afterTaskWrite);
}

export function setTaskParent(taskID: string, parentTaskID: string | null): Promise<RecordTask> {
	markTaskSnapshotStale();
	return invokeTool<RecordTask>('task_update', { taskHint: taskID, parentTaskHint: parentTaskID ?? '' }).then(afterTaskWrite);
}

export function linkTaskChildren(parentTaskID: string, childTaskIDs: string[]): Promise<RecordTask> {
	markTaskSnapshotStale();
	return invokeTool<RecordTask>('task_update', { taskHint: parentTaskID, childTaskHints: childTaskIDs }).then(afterTaskWrite);
}

export function setTaskLabels(written: {
	businesses: WrittenRecordLabel[];
	types: WrittenRecordLabel[];
	etcBusinessColor?: string;
	etcTypeColor?: string;
}): Promise<RecordTaskLabels> {
	markTaskSnapshotStale();
	return invokeTool<RecordTaskLabels>('task_vocabulary_set', written).then(afterTaskWrite);
}

function afterTaskWrite<T>(value: T): T {
	markTaskSnapshotStale();
	return value;
}
