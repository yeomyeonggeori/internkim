import { describe, expect, test } from 'bun:test';
import { dueTextOf } from '../../../src/lib/menu-bar/menu-bar-format';
import { dueOf, isDueUrgent, remainingWorkOf } from '../../../src/lib/menu-bar/my-work';
import { menuBarText } from '../../../src/lib/menu-bar/text';
import type { RecordTask } from '../../../src/lib/task/task-record';

const today = '2026-12-16';

describe('my work this week', () => {
	test('leaves out completed, rejected and stopped work and sorts the rest by due date', () => {
		const tasks: RecordTask[] = [
			{ taskID: 'later', status: 'planned', endDate: '2026-12-18' },
			{ taskID: 'done', status: 'completed', endDate: '2026-12-15' },
			{ taskID: 'undated', status: 'requested' },
			{ taskID: 'rejected', status: 'rejected', endDate: '2026-12-16' },
			{ taskID: 'stopped', status: 'stopped', endDate: '2026-12-16' },
			{ taskID: 'soon', status: 'in_progress', endDate: '2026-12-16' }
		];
		expect(remainingWorkOf(tasks).map((task) => task.taskID)).toEqual(['soon', 'later', 'undated']);
	});

	test('reads the due date against today', () => {
		expect(dueOf('2026-12-15', today)).toEqual({ kind: 'past', weekdayIndex: -1 });
		expect(dueOf('2026-12-16', today)).toEqual({ kind: 'today', weekdayIndex: -1 });
		expect(dueOf('2026-12-17', today)).toEqual({ kind: 'tomorrow', weekdayIndex: -1 });
		expect(dueOf('2026-12-18', today)).toEqual({ kind: 'later', weekdayIndex: 5 });
		expect(dueOf(undefined, today)).toEqual({ kind: 'none', weekdayIndex: -1 });
	});

	test('marks work due today or already past as urgent', () => {
		expect(isDueUrgent(dueOf('2026-12-10', today))).toBe(true);
		expect(isDueUrgent(dueOf('2026-12-16', today))).toBe(true);
		expect(isDueUrgent(dueOf('2026-12-17', today))).toBe(false);
	});

	test('says when work is due in the words of the panel', () => {
		const text = menuBarText.ko;
		expect(['2026-12-10', '2026-12-16', '2026-12-17', '2026-12-18', undefined].map((day) => dueTextOf(dueOf(day, today), text))).toEqual(['지남', '오늘까지', '내일까지', '금요일', '']);
	});
});
