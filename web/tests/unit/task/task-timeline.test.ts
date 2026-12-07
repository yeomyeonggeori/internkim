import { describe, expect, test } from 'bun:test';
import { buildTaskTimeline } from '../../../src/routes/task/task-timeline';
import type { Task } from '../../../src/routes/task/task-types';

function taskWith(fields: Partial<Task>): Task {
	return {
		id: 'task', ownerID: '', ownerName: '', participantIDs: [], participantNames: [], business: null, type: null,
		content: '업무', size: '', status: 'planned', weekCode: '', ...fields
	};
}

describe('task timeline', () => {
	test('lists only what has happened, oldest first, children between the task starting and finishing', () => {
		const task = taskWith({ status: 'completed', createdAt: '2026-12-01T01:00:00.000Z', startDate: '2026-12-02', endDate: '2026-12-09' });
		const finishedChild = taskWith({ id: 'finished', status: 'completed', startDate: '2026-12-03', endDate: '2026-12-05' });
		const unstartedChild = taskWith({ id: 'unstarted', status: 'planned', startDate: '2026-12-04' });

		const events = buildTaskTimeline(task, [finishedChild, unstartedChild], '2026-12-07');

		expect(events.map((event) => [event.kind, event.day, event.kind === 'created' ? undefined : event.child?.id])).toEqual([
			['created', '2026-12-01', undefined],
			['started', '2026-12-02', undefined],
			['started', '2026-12-03', 'finished'],
			['completed', '2026-12-05', 'finished'],
			['completed', '2026-12-09', undefined]
		]);
	});

	test('a start still ahead is not an event, and a request names who asked', () => {
		const task = taskWith({ status: 'in_progress', createdAt: '2026-12-01T01:00:00.000Z', startDate: '2026-12-10', requesterID: 'asker', requesterName: '박예시' });

		const events = buildTaskTimeline(task, [], '2026-12-07');

		expect(events).toEqual([{ kind: 'created', day: '2026-12-01', instant: '2026-12-01T01:00:00.000Z', requesterName: '박예시' }]);
	});

	test('the same day keeps the order work happens in', () => {
		const task = taskWith({ status: 'completed', createdAt: '2026-12-01T01:00:00.000Z', startDate: '2026-12-01', endDate: '2026-12-01' });
		const child = taskWith({ id: 'child', status: 'completed', startDate: '2026-12-01', endDate: '2026-12-01' });

		const kinds = buildTaskTimeline(task, [child], '2026-12-07').map((event) => (event.kind !== 'created' && event.child ? `child-${event.kind}` : event.kind));

		expect(kinds).toEqual(['created', 'started', 'child-started', 'child-completed', 'completed']);
	});
});
