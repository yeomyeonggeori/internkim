import CalendarIcon from '@lucide/svelte/icons/calendar';
import CheckIcon from '@lucide/svelte/icons/check';
import LoaderIcon from '@lucide/svelte/icons/loader';
import PauseIcon from '@lucide/svelte/icons/pause';
import SendHorizontalIcon from '@lucide/svelte/icons/send-horizontal';
import XIcon from '@lucide/svelte/icons/x';
import {
	isTaskStatusCompleted,
	isTaskStatusInProgress,
	isTaskStatusPaused,
	isTaskStatusRejected,
	isTaskStatusRequested,
	isTaskStatusStopped
} from './task-status';

export type TaskStatusIcon = typeof CheckIcon;
export type TaskStatusIconName = 'check' | 'x' | 'pause' | 'loader' | 'send' | 'calendar';
export type TaskStatusVariant = 'default' | 'secondary' | 'destructive' | 'outline';

const taskStatusOrder: Array<(status: string) => boolean> = [
	(status) => isTaskStatusRejected(status) || isTaskStatusStopped(status),
	isTaskStatusCompleted,
	isTaskStatusPaused,
	isTaskStatusInProgress
];

const taskStatusIcons: Record<TaskStatusIconName, TaskStatusIcon> = {
	check: CheckIcon,
	x: XIcon,
	pause: PauseIcon,
	loader: LoaderIcon,
	send: SendHorizontalIcon,
	calendar: CalendarIcon
};

export function taskStatusIconName(status: string): TaskStatusIconName {
	if (isTaskStatusCompleted(status)) return 'check';
	if (isTaskStatusRejected(status) || isTaskStatusStopped(status)) return 'x';
	if (isTaskStatusPaused(status)) return 'pause';
	if (isTaskStatusInProgress(status)) return 'loader';
	if (isTaskStatusRequested(status)) return 'send';
	return 'calendar';
}

export function taskStatusIcon(status: string): TaskStatusIcon {
	return taskStatusIcons[taskStatusIconName(status)];
}

export function taskStatusVariant(status: string): TaskStatusVariant {
	if (isTaskStatusInProgress(status)) return 'default';
	if (isTaskStatusRejected(status) || isTaskStatusStopped(status)) return 'destructive';
	if (isTaskStatusCompleted(status)) return 'secondary';
	return 'outline';
}

export function taskStatusRank(status: string): number {
	const matched = taskStatusOrder.findIndex((matches) => matches(status));
	return matched === -1 ? taskStatusOrder.length : matched;
}
