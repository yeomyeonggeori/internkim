import { describe, expect, test } from 'bun:test';
import { taskReportOf, taskReportSpan, type CompletedTask } from '../../../src/lib/task/task-report';

const weekStart = '2026-08-10';
const sample = { personID: 'sample-member', name: '이샘플' };
const other = { personID: 'other-member', name: '박예시' };

function completed(completedOn: string, fields: Partial<CompletedTask> = {}): CompletedTask {
	return { participantIDs: [sample.personID], business: '', type: '', size: 'M', completedOn, ...fields };
}

function scoresOf(tasks: CompletedTask[]) {
	return taskReportOf(tasks, [sample], weekStart).people[0];
}

describe('what each person scored', () => {
	test('is the baseline at a steady five-week pace', () => {
		const scored = scoresOf(['2026-08-10', '2026-08-03', '2026-07-27', '2026-07-20', '2026-07-13'].map((day) => completed(day)));

		expect(scored).toEqual({
			...sample,
			score: 105,
			weeklyScore: 100,
			monthlyScore: 111,
			weeklyDistancesKm: [3, 3, 3, 3, 3],
			monthlyDistancesKm: [6, 9, 0, 0, 0]
		});
	});

	test('gives everyone taking part the whole distance, highest score first', () => {
		const shared = completed('2026-08-10', { participantIDs: [sample.personID, other.personID, other.personID] });
		const alone = completed('2026-07-27', { participantIDs: [other.personID] });

		const { people } = taskReportOf([shared, alone], [other, sample], weekStart);

		expect(people.map((person) => [person.name, person.weeklyDistancesKm])).toEqual([
			['이샘플', [3, 0, 0, 0, 0]],
			['박예시', [3, 0, 3, 0, 0]]
		]);
	});

	test('counts the fifth week back but not the sixth', () => {
		expect(scoresOf([completed('2026-07-13')]).weeklyScore).toBe(85);
		expect(scoresOf([completed('2026-07-06')]).weeklyScore).toBe(0);
	});

	test('counts work dated later this month toward the month but not the week', () => {
		expect(scoresOf([completed('2026-08-17')])).toMatchObject({ weeklyScore: 0, monthlyScore: 115 });
		expect(scoresOf([completed('2026-09-07')])).toMatchObject({ weeklyScore: 0, monthlyScore: 0 });
	});

	test('counts months back across a new year', () => {
		const { people } = taskReportOf([completed('2026-11-30')], [sample], '2027-01-04');

		expect(people[0].monthlyDistancesKm).toEqual([0, 0, 3, 0, 0]);
	});

	test('ignores a size no definition names', () => {
		expect(scoresOf([completed('2026-08-10', { size: 'HUGE' })]).score).toBe(0);
	});

	test('averages only the scores above zero', () => {
		const report = taskReportOf([completed('2026-08-10')], [sample, other], weekStart);

		expect(report.averageScore).toBe(report.people[0].score);
	});
});

describe('what the company completed', () => {
	const report = taskReportOf([
		completed('2026-08-10', { size: 'L', type: '구현', business: '샘플거리' }),
		completed('2026-08-12', { size: 'S', type: '회의', business: '김인턴' }),
		completed('2026-08-12', { size: 'M' }),
		completed('2026-08-03', { size: 'XL', type: '구현', business: '샘플거리' }),
		completed('2026-07-31', { size: 'XS' })
	], [sample], weekStart);

	test('names the week it covers', () => {
		expect(report).toMatchObject({ weekCode: '26W33', weekStart: '2026-08-10', weekEnd: '2026-08-16' });
	});

	test('is broken down by day and type', () => {
		expect(report.days.map((day) => day.distanceKm)).toEqual([5, 0, 5, 0, 0, 0, 0]);
		expect(report.days[2]).toEqual({
			date: '2026-08-12',
			distanceKm: 5,
			types: [{ name: '', distanceKm: 3 }, { name: '회의', distanceKm: 2 }]
		});
	});

	test('is broken down by business for this week alone', () => {
		expect(report.businesses).toEqual([
			{ name: '샘플거리', distanceKm: 5 },
			{ name: '', distanceKm: 3 },
			{ name: '김인턴', distanceKm: 2 }
		]);
	});

	test('runs up day by day beside the week and the month before', () => {
		expect(report.weeklyTrend).toEqual({ currentKm: [5, 5, 10, 10, 10, 10, 10], previousKm: [8, 8, 8, 8, 8, 8, 8] });
		expect(report.monthlyTrend.currentKm).toHaveLength(31);
		expect(report.monthlyTrend.currentKm.at(-1)).toBe(18);
		expect(report.monthlyTrend.previousKm.at(-1)).toBe(1);
	});
});

test('the span reaches five months back and to the end of the month or the week, whichever is later', () => {
	expect(taskReportSpan('2026-08-10')).toEqual({ firstDay: '2026-04-01', lastDay: '2026-08-31' });
	expect(taskReportSpan('2026-08-31')).toEqual({ firstDay: '2026-04-01', lastDay: '2026-09-06' });
	expect(taskReportSpan('2027-02-01')).toEqual({ firstDay: '2026-10-01', lastDay: '2027-02-28' });
});
