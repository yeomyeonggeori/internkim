import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { clearStoredTaskSnapshot, storeTaskWindowSnapshot, storedTaskWindowSnapshot, subscribeTaskSnapshotInvalidation } from '../../../src/routes/task/task-snapshot-storage';
import { taskWindowKey } from '../../../src/lib/task/task-window';
import type { TaskState } from '../../../src/routes/task/task-types';

const boardWindow = { kind: 'board' as const, weekStartISO: '2026-09-28' };
const boardKey = taskWindowKey(boardWindow);
const state: TaskState = {
	window: boardWindow,
	peopleReady: true,
	tasks: [], members: [], statusOptions: [], currentUserEmail: 'member@example.com', currentUserName: 'Sample', isAdmin: false,
	metrics: { totalTasks: 0, completedTasks: 0, requestedTasks: 0, pausedTasks: 0, stoppedTasks: 0, statusCounts: {}, businessCounts: {}, typeCounts: {} },
	definitions: { categories: [], types: [], sizes: [] }
};
const scope = JSON.stringify(['plane', 'company', 'member', 'member']);
const storageKey = 'internkim:task-window-snapshots:v1';
let previousWindow: PropertyDescriptor | undefined;
let values: Map<string, string>;
let storage: Storage;

beforeEach(() => {
	previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
	values = new Map();
	storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: key => { values.delete(key); } } as Storage;
	Object.defineProperty(globalThis, 'window', { value: { localStorage: storage }, configurable: true });
});
afterEach(() => {
	if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
	else Reflect.deleteProperty(globalThis, 'window');
});

describe('durable task snapshots', () => {
	test('a fetched preview without a validated directory is never persisted', () => {
		storeTaskWindowSnapshot(scope, { ...state, peopleReady: false }, 1000);
		expect(values.size).toBe(0);
	});

	test('the whole history is never persisted', () => {
		storeTaskWindowSnapshot(scope, { ...state, window: { kind: 'history' } }, 1000);
		expect(values.size).toBe(0);
	});

	test('a window is scoped by account and by window', () => {
		const board: TaskState = { ...state, childProgressByParent: { parent: { completed: 3, total: 5, percent: 60 } } };
		storeTaskWindowSnapshot(scope, board, 1000);
		expect(storedTaskWindowSnapshot(scope, boardKey, 2000)?.state).toEqual(board);
		expect(storedTaskWindowSnapshot(scope, taskWindowKey({ kind: 'board', weekStartISO: '2026-10-05' }), 2000)).toBeNull();
		expect(storedTaskWindowSnapshot(scope, taskWindowKey({ kind: 'period', fromDate: '2026-09-28', toDate: '2026-10-04' }), 2000)).toBeNull();
		expect(storedTaskWindowSnapshot('other-scope', boardKey, 2000)).toBeNull();
	});

	test('window snapshots are bounded and expire', () => {
		for (let index = 0; index < 8; index++) storeTaskWindowSnapshot(`scope-${index}`, state, 1000 + index);
		expect(storedTaskWindowSnapshot('scope-0', boardKey, 2000)).toBeNull();
		expect(storedTaskWindowSnapshot('scope-7', boardKey, 2000)).not.toBeNull();
		expect(storedTaskWindowSnapshot('scope-7', boardKey, 1007 + 86400001)).toBeNull();
	});

	test('a write clears the scope and immediately notifies mounted read guards', () => {
		storeTaskWindowSnapshot(scope, state, 1000);
		let invalidations = 0;
		const unsubscribe = subscribeTaskSnapshotInvalidation(() => { invalidations++; });
		clearStoredTaskSnapshot(scope);
		expect(invalidations).toBe(1);
		expect(storedTaskWindowSnapshot(scope, boardKey, 2000)).toBeNull();
		unsubscribe();
		clearStoredTaskSnapshot(scope);
		expect(invalidations).toBe(1);
	});

	test('clearing removes the snapshots that older builds left behind', () => {
		values.set('internkim:task-snapshot:v1', '{}');
		values.set('internkim:task-board-snapshots:v1', '[]');
		clearStoredTaskSnapshot();
		expect(values.size).toBe(0);
	});

	test('rejects a changed version, invalid data, a mismatched window key and future timestamps', () => {
		for (const change of [{ version: 2 }, { state: {} }, { windowKey: 'board:2026-10-05' }, { savedAt: 3000 }]) {
			storeTaskWindowSnapshot(scope, state, 1000);
			const stored: unknown[] = JSON.parse(values.get(storageKey) ?? '[]');
			values.set(storageKey, JSON.stringify([{ ...(stored[0] as object), ...change }]));
			expect(storedTaskWindowSnapshot(scope, boardKey, 2000)).toBeNull();
		}
	});

	test('storage read and quota failures leave server loading available', () => {
		Object.defineProperty(globalThis, 'window', { value: { get localStorage() { throw new Error('blocked'); } }, configurable: true });
		expect(() => storeTaskWindowSnapshot(scope, state)).not.toThrow();
		expect(storedTaskWindowSnapshot(scope, boardKey)).toBeNull();
		expect(() => clearStoredTaskSnapshot()).not.toThrow();
	});

	test('targeted invalidation preserves another scope and logout removes everything', () => {
		storeTaskWindowSnapshot(scope, state);
		clearStoredTaskSnapshot('another-scope');
		expect(storedTaskWindowSnapshot(scope, boardKey)).not.toBeNull();
		clearStoredTaskSnapshot();
		expect(values.size).toBe(0);
	});

	test('reuses parsed snapshots when raw storage is unchanged and re-parses when mutated externally', () => {
		storeTaskWindowSnapshot(scope, state, 1000);
		const first = storedTaskWindowSnapshot(scope, boardKey, 2000);
		const second = storedTaskWindowSnapshot(scope, boardKey, 2500);
		expect(first).not.toBeNull();
		expect(second).toBe(first);

		const stored: { state: TaskState }[] = JSON.parse(values.get(storageKey) ?? '[]');
		values.set(storageKey, JSON.stringify([{ ...stored[0], state: { ...state, currentUserName: 'Updated' } }]));
		expect(storedTaskWindowSnapshot(scope, boardKey, 2500)?.state.currentUserName).toBe('Updated');
	});
});
