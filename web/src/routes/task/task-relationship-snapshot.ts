import type { Task } from './task-types';

export function relationshipTasksWithSnapshot(shownTasks: Task[], snapshotTasks: Task[]): Task[] {
	const shownTaskIDs = new Set(shownTasks.map((task) => task.id));
	return [...shownTasks, ...snapshotTasks.filter((task) => !shownTaskIDs.has(task.id))];
}
