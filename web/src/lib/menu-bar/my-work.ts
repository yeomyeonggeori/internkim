import type { RecordTask } from '$lib/task/task-record';
import { isTaskStatusFinished } from '../../routes/task/task-status';
import { shiftDay, weekdayOf, weekdays } from '$lib/time';

export type DueKind = 'past' | 'today' | 'tomorrow' | 'later' | 'none';

export type Due = { kind: DueKind; weekdayIndex: number };

export function remainingWorkOf(tasks: RecordTask[]): RecordTask[] {
	return tasks.filter((task) => !isTaskStatusFinished(task.status ?? '')).sort(byDueDate);
}

export function dueOf(endDate: string | undefined, today: string): Due {
	const day = endDate?.trim().slice(0, 10) ?? '';
	if (!day) return { kind: 'none', weekdayIndex: -1 };
	if (day < today) return { kind: 'past', weekdayIndex: -1 };
	if (day === today) return { kind: 'today', weekdayIndex: -1 };
	if (day === shiftDay(today, 1)) return { kind: 'tomorrow', weekdayIndex: -1 };
	return { kind: 'later', weekdayIndex: weekdays.indexOf(weekdayOf(day)) };
}

export function isDueUrgent(due: Due): boolean {
	return due.kind === 'past' || due.kind === 'today';
}

function byDueDate(left: RecordTask, right: RecordTask): number {
	const leftDay = left.endDate?.trim() || '9999-12-31';
	const rightDay = right.endDate?.trim() || '9999-12-31';
	return leftDay.localeCompare(rightDay);
}
