import { describe, expect, test } from 'bun:test';
import { buildTaskPersonalScoreDetail } from '../../src/routes/task/task-personal-score-detail-model';
import type { TaskReport } from '../../src/lib/task/task-report-contract';
import type { TaskMember, TaskSummary } from '../../src/routes/task/task-types';

describe('personal score detail', () => {
	test('shows how the score the record answered for the signed-in member came about', () => {
		const detail = buildTaskPersonalScoreDetail(taskSummary({ report }));

		expect(detail).toMatchObject({ memberName: '김철수', overallScore: 113 });
		expect(detail?.weekly.totalScore).toBe(113);
		expect(detail?.weekly.rows.map((row) => row.completedDistance)).toEqual([4, 2, 0, 0, 0]);
		expect(detail?.monthly.totalScore).toBe(112);
		expect(detail?.monthly.rows.map((row) => row.completedDistance)).toEqual([6, 0, 0, 0, 0]);
	});

	test('returns null until the report is read, or for someone it does not hold', () => {
		expect(buildTaskPersonalScoreDetail(taskSummary({}))).toBe(null);
		expect(buildTaskPersonalScoreDetail(taskSummary({ report, currentUserEmail: 'missing@example.com' }))).toBe(null);
	});
});

const report: TaskReport = {
	weekCode: '26W23',
	weekStart: '2026-06-01',
	weekEnd: '2026-06-07',
	averageScore: 113,
	people: [
		{ personID: 'member-2', name: '다른 사람', score: 90, weeklyScore: 90, monthlyScore: 90, weeklyDistancesKm: [1, 1, 1, 1, 1], monthlyDistancesKm: [1, 1, 1, 1, 1] },
		{ personID: 'member-1', name: '김철수', score: 113, weeklyScore: 113, monthlyScore: 112, weeklyDistancesKm: [4, 2, 0, 0, 0], monthlyDistancesKm: [6, 0, 0, 0, 0] }
	],
	days: [],
	businesses: [],
	weeklyTrend: { currentKm: [], previousKm: [] },
	monthlyTrend: { currentKm: [], previousKm: [] },
	sizes: []
};

const members: TaskMember[] = [
	{ id: 'member-1', name: '김철수', email: 'member@example.com', role: 'member' },
	{ id: 'member-2', name: '다른 사람', email: 'other@example.com', role: 'member' }
];

function taskSummary(overrides: Partial<TaskSummary>): TaskSummary {
	return {
		window: { kind: 'report', weekStartISO: '2026-06-01' },
		peopleReady: true,
		week: {
			code: '26W23',
			startISO: '2026-06-01',
			endISO: '2026-06-07',
			previous: '26W22',
			next: '26W24',
			isCurrent: true
		},
		members,
		tasks: [],
		metrics: {
			totalTasks: 0,
			completedTasks: 0,
			requestedTasks: 0,
			pausedTasks: 0,
			stoppedTasks: 0,
			statusCounts: {},
			businessCounts: {},
			typeCounts: {}
		},
		definitions: { categories: [], types: [], sizes: [] },
		statusOptions: [],
		currentUserEmail: 'member@example.com',
		currentUserName: '김철수',
		isAdmin: false,
		...overrides
	};
}
