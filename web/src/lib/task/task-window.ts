export type TaskWindow =
	| { kind: 'board'; weekStartISO: string }
	| { kind: 'period'; fromDate: string; toDate: string }
	| { kind: 'report'; fromDate: string; toDate: string }
	| { kind: 'history' };

export type TaskWindowToolCall = { name: string; input: Record<string, unknown> };

const dateISOPattern = /^\d{4}-\d{2}-\d{2}$/;

export function taskWindowKey(window: TaskWindow): string {
	switch (window.kind) {
		case 'board': return `board:${window.weekStartISO}`;
		case 'period': return `period:${window.fromDate}:${window.toDate}`;
		case 'report': return `report:${window.fromDate}:${window.toDate}`;
		case 'history': return 'history';
	}
}

export function taskWindowToolCall(window: TaskWindow): TaskWindowToolCall {
	switch (window.kind) {
		case 'board': return { name: 'task_board_get', input: { scope: 'all', boardWeek: window.weekStartISO } };
		case 'period': return { name: 'task_period_list', input: { scope: 'all', fromDate: window.fromDate, toDate: window.toDate } };
		case 'report': return { name: 'task_period_list', input: { scope: 'all', fromDate: window.fromDate, toDate: window.toDate, status: 'completed' } };
		case 'history': return { name: 'task_list', input: { scope: 'all', everyWeek: true } };
	}
}

export function windowCarriesStandingScores(window: TaskWindow): boolean {
	return window.kind === 'report' || window.kind === 'history';
}

export function isTaskWindow(value: unknown): value is TaskWindow {
	if (!value || typeof value !== 'object' || !('kind' in value)) return false;
	if (value.kind === 'history') return true;
	if (value.kind === 'board') return 'weekStartISO' in value && isDateISO(value.weekStartISO);
	if (value.kind !== 'period' && value.kind !== 'report') return false;
	return 'fromDate' in value && 'toDate' in value && isDateISO(value.fromDate) && isDateISO(value.toDate);
}

function isDateISO(value: unknown): boolean {
	return typeof value === 'string' && dateISOPattern.test(value);
}
