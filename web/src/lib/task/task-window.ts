export type TaskWindow =
	| { kind: 'board'; weekStartISO: string }
	| { kind: 'period'; fromDate: string; toDate: string }
	| { kind: 'report'; weekStartISO: string }
	| { kind: 'history' };

export type ListedTaskWindow = Exclude<TaskWindow, { kind: 'report' }>;

export type TaskWindowToolCall = { name: string; input: Record<string, unknown> };

const dateISOPattern = /^\d{4}-\d{2}-\d{2}$/;

export function taskWindowKey(window: TaskWindow): string {
	switch (window.kind) {
		case 'board': return `board:${window.weekStartISO}`;
		case 'period': return `period:${window.fromDate}:${window.toDate}`;
		case 'report': return `report:${window.weekStartISO}`;
		case 'history': return 'history';
	}
}

export function taskWindowToolCall(window: ListedTaskWindow): TaskWindowToolCall {
	switch (window.kind) {
		case 'board': return { name: 'task_board_get', input: { scope: 'all', boardWeek: window.weekStartISO } };
		case 'period': return { name: 'task_period_list', input: { scope: 'all', fromDate: window.fromDate, toDate: window.toDate } };
		case 'history': return { name: 'task_list', input: { scope: 'all', everyWeek: true } };
	}
}

export function isTaskWindow(value: unknown): value is TaskWindow {
	if (!value || typeof value !== 'object' || !('kind' in value)) return false;
	if (value.kind === 'history') return true;
	if (value.kind === 'board' || value.kind === 'report') return 'weekStartISO' in value && isDateISO(value.weekStartISO);
	if (value.kind !== 'period') return false;
	return 'fromDate' in value && 'toDate' in value && isDateISO(value.fromDate) && isDateISO(value.toDate);
}

function isDateISO(value: unknown): boolean {
	return typeof value === 'string' && dateISOPattern.test(value);
}
