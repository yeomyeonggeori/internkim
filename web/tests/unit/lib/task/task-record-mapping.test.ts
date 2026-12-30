import { describe, expect, test } from 'bun:test';
import { taskOf, writtenTaskOf, taskStatePreviewOf, taskWeeklySummaryOf } from '../../../../src/lib/task/task-state';
import { mergeTaskSummary } from '../../../../src/routes/task/task-api';
import { defaultParticipantFilterIDs, filterTasks } from '../../../../src/routes/task/task-workspace-model';
import type { RecordTask } from '../../../../src/lib/task/task-record';
import type { Task } from '../../../../src/routes/task/task-types';

function answered(fields: Partial<RecordTask> = {}): RecordTask {
	return {
		taskID: 'task-1',
		content: '보고서 초안',
		status: 'in_progress',
		size: 'M',
		ownerID: 'member-1',
		ownerName: '이샘플',
		participantIDs: ['member-1'],
		participantNames: ['이샘플'],
		weekCode: '26W36',
		...fields
	};
}

function drafted(fields: Partial<Task> = {}): Task {
	return {
		id: 'task-1',
		ownerID: 'member-1',
		ownerName: '이샘플',
		participantIDs: ['member-1'],
		participantNames: ['이샘플'],
		business: null,
		type: null,
		content: '보고서 초안',
		size: 'M',
		status: 'planned',
		weekCode: '26W36',
		...fields
	};
}

describe('a task the record answered', () => {
	test('the progressive board uses verified viewer identity before the directory arrives', () => {
		const state = taskStatePreviewOf({
			scope: 'everyone', count: 2,
			tasks: [answered(), answered({ taskID: 'other-task', participantIDs: ['member-2'] })],
			registeredLabels: { businesses: [], types: [], sizes: [], statuses: [] }
		}, { memberID: 'member-1', email: 'member1@example.com', name: '이샘플', isAdmin: false }, { kind: 'board', weekStartISO: '2026-08-31' });
		const summary = mergeTaskSummary(state, taskWeeklySummaryOf(state, '26W36'));
		const participantFilterIDs = defaultParticipantFilterIDs(summary);
		expect(participantFilterIDs).toEqual(['member-1']);
		expect(filterTasks(state.tasks, { participantFilterIDs, searchText: '', statusFilter: 'all', businessFilter: 'all', typeFilter: 'all' }).map(task => task.id)).toEqual(['task-1']);
		expect(state.tasks).toHaveLength(2);
		expect(state.isAdmin).toBe(false);
	});
	test('is counted by its children wherever they are, unless they were all stopped', () => {
		const state = taskStatePreviewOf({
			scope: 'everyone', count: 5,
			tasks: [
				answered({ taskID: 'parent-here' }),
				answered({ taskID: 'child', parentTaskID: 'parent-here' }),
				answered({ taskID: 'parent-of-another-week' }),
				answered({ taskID: 'parent-of-stopped' }),
				answered({ taskID: 'stopped-child', parentTaskID: 'parent-of-stopped', status: 'stopped' })
			],
			childProgress: [{ parentTaskID: 'parent-of-another-week', completed: 1, total: 2, percent: 50 }],
			registeredLabels: { businesses: [], types: [], sizes: [], statuses: [] }
		}, { memberID: 'member-1', email: 'member1@example.com', name: '이샘플', isAdmin: false }, { kind: 'history' });

		expect(state.tasks.filter((task) => task.isCountedByChildren).map((task) => task.id).sort()).toEqual(['parent-here', 'parent-of-another-week']);
	});
	test('carries whether the record lets the viewer delete it', () => {
		expect(taskOf(answered({ canDelete: true })).canDelete).toBe(true);
		expect(taskOf(answered({ canDelete: false })).canDelete).toBe(false);
		expect(taskOf(answered()).canDelete).toBe(false);
	});
	test('carries whether the record lets the viewer change who takes part', () => {
		expect(taskOf(answered({ canUpdate: true })).canUpdate).toBe(true);
		expect(taskOf(answered()).canUpdate).toBe(false);
	});
	test('carries the parent, the requester and when it was created', () => {
		const task = taskOf(
			answered({
				parentTaskID: 'parent-1',
				requesterID: 'member-2',
				requesterName: '박예시',
				createdAt: '2026-08-11T09:30:00Z'
			})
		);

		expect(task.parentTaskID).toBe('parent-1');
		expect(task.requesterID).toBe('member-2');
		expect(task.requesterName).toBe('박예시');
		expect(task.createdAt).toBe('2026-08-11T09:30:00Z');
	});

	test('reads an empty parent, requester or date as none of one', () => {
		const task = taskOf(answered({ parentTaskID: '', requesterID: '', startDate: '', endDate: '' }));

		expect(task.parentTaskID).toBeUndefined();
		expect(task.requesterID).toBeUndefined();
		expect(task.startDate).toBeUndefined();
		expect(task.endDate).toBeUndefined();
	});

	test('refuses a status the board has no column for', () => {
		expect(() => taskOf(answered({ status: 'blocked' }))).toThrow('unsupported task status: blocked');
	});

	test('takes the days the record settled rather than working them out again', () => {
		const task = taskOf(answered({ startDate: '2026-09-01', endDate: '2026-09-04', weekCode: '26W36' }));

		expect(task.startDate).toBe('2026-09-01');
		expect(task.endDate).toBe('2026-09-04');
		expect(task.weekCode).toBe('26W36');
	});
});

describe('a task the board is writing', () => {
	test('sends the days it holds, and an empty one to take a date off', () => {
		expect(writtenTaskOf(drafted({ startDate: '2026-09-01' }))).toMatchObject({
			startsAt: '2026-09-01',
			endsAt: ''
		});
	});

	test('sends an empty label to file the work under none', () => {
		expect(writtenTaskOf(drafted({ business: null, type: null }))).toMatchObject({ business: '', type: '' });
	});

	test('leaves out a size it does not hold, because no size is not a size', () => {
		expect('size' in writtenTaskOf(drafted({ size: '' }))).toBe(false);
		expect(writtenTaskOf(drafted({ size: 'L' })).size).toBe('L');
	});

	test('gives a task with no title one, because the record refuses a task without', () => {
		expect(writtenTaskOf(drafted({ content: '' })).title).toBe('(제목 없음)');
	});

	test('names everyone taking part, which replaces who was on it', () => {
		expect(writtenTaskOf(drafted({ participantIDs: ['member-1', 'member-2'] })).participantPersonHints).toEqual([
			'member-1',
			'member-2'
		]);
	});
});
