import { isTaskStatusCompleted, isTaskStatusInProgress, isTaskStatusPaused, isTaskStatusPlanned, isTaskStatusRejected, isTaskStatusRequested, isTaskStatusStopped } from './task-status';

export function statusBadgeClass(status: string): string {
	if (isTaskStatusCompleted(status)) return 'bg-[#d4edbc] text-[#1f3826] dark:bg-[#1f3826] dark:text-[#d4edbc] border-transparent';
	if (isTaskStatusInProgress(status)) return 'bg-[#bfe1f6] text-[#0b3d63] dark:bg-[#0b3d63] dark:text-[#bfe1f6] border-transparent';
	if (isTaskStatusPlanned(status)) return 'bg-[#ffe5a0] text-[#473821] dark:bg-[#473821] dark:text-[#ffe5a0] border-transparent';
	if (isTaskStatusRequested(status)) return 'bg-[#e2e8f0] text-[#1e293b] dark:bg-[#1e293b] dark:text-[#e2e8f0] border-transparent';
	if (isTaskStatusPaused(status)) return 'bg-[#e9ddfb] text-[#3b1d6e] dark:bg-[#2e1a52] dark:text-[#e2d4fb] border-transparent';
	if (isTaskStatusRejected(status) || isTaskStatusStopped(status)) return 'bg-[#f6c1bd] text-[#5b1c14] dark:bg-[#5b1c14] dark:text-[#f6c1bd] border-transparent';
	return 'bg-muted text-muted-foreground dark:bg-muted border-transparent';
}

export function sizeBadgeClass(size: string): string {
	const baseClass = 'rounded-md border border-transparent tabular-nums text-white shadow-none';
	switch (size) {
		case 'XS':
			return `${baseClass} bg-[#6b7280]`;
		case 'S':
			return `${baseClass} bg-[#2563eb]`;
		case 'M':
			return `${baseClass} bg-success`;
		case 'L':
			return `${baseClass} bg-[#d97706]`;
		case 'XL':
			return `${baseClass} bg-[#dc2626]`;
		case 'XXL':
			return `${baseClass} bg-[#991b1b]`;
		default:
			return `${baseClass} bg-muted-foreground`;
	}
}

export function compareOptionalDate(left: string | undefined, right: string | undefined): number {
	const leftValue = left ?? '';
	const rightValue = right ?? '';
	if (leftValue === rightValue) return 0;
	if (!leftValue) return 1;
	if (!rightValue) return -1;
	return leftValue < rightValue ? -1 : 1;
}
