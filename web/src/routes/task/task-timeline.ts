import { localDateISO } from './task-roadmap-model';
import { isTaskStatusCompleted, isTaskStatusPlanned, isTaskStatusRequested } from './task-status';
import type { Task } from './task-types';

export type TaskTimelineEvent =
	| { kind: 'created'; day: string; instant: string; requesterName?: string }
	| { kind: 'started' | 'completed'; day: string; child?: Task };

export function buildTaskTimeline(task: Task, children: Task[], today: string): TaskTimelineEvent[] {
	const events = [...createdEvents(task), ...progressEvents(task, today), ...children.flatMap((child) => progressEvents(child, today, child))];
	return events.toSorted((left, right) => left.day.localeCompare(right.day) || orderOf(left) - orderOf(right));
}

function createdEvents(task: Task): TaskTimelineEvent[] {
	if (!task.createdAt) return [];
	const created = new Date(task.createdAt);
	if (Number.isNaN(created.getTime())) return [];
	return [{ kind: 'created', day: localDateISO(created), instant: task.createdAt, requesterName: task.requesterID ? task.requesterName : undefined }];
}

function progressEvents(task: Task, today: string, child?: Task): TaskTimelineEvent[] {
	const events: TaskTimelineEvent[] = [];
	if (hasStarted(task, today) && task.startDate) events.push({ kind: 'started', day: task.startDate, child });
	if (isTaskStatusCompleted(task.status) && task.endDate) events.push({ kind: 'completed', day: task.endDate, child });
	return events;
}

function hasStarted(task: Task, today: string): boolean {
	if (!task.startDate || task.startDate > today) return false;
	return !isTaskStatusPlanned(task.status) && !isTaskStatusRequested(task.status);
}

function orderOf(event: TaskTimelineEvent): number {
	if (event.kind === 'created') return 0;
	if (!event.child) return event.kind === 'started' ? 1 : 4;
	return event.kind === 'started' ? 2 : 3;
}
