import { everyPageOf } from '$lib/record/every-page';
import type { RecordTask } from '$lib/task/task-record';
import { ListedRead } from './listed-read.svelte';
import { remainingWorkOf } from './my-work';

type TaskListPage = { tasks: RecordTask[]; nextCursor?: string };

async function readMyWork(): Promise<RecordTask[]> {
	const pages = await everyPageOf<TaskListPage>('task_list', {});
	return remainingWorkOf(pages.flatMap((page) => page.tasks));
}

export const menuBarWork = new ListedRead(readMyWork, 'the own work of this week');
