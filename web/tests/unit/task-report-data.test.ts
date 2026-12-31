import { describe, expect, test } from 'bun:test';
import type { TaskReport } from '../../src/lib/task/task-report-contract';
import { buildTaskReportSections, type TaskReportCopy, type TaskReportSectionLabels } from '../../src/routes/task/report/task-report-data';

const koreanReportCopy: TaskReportCopy = {
	weekdays: ['월', '화', '수', '목', '금', '토', '일'],
	etcLabel: '기타',
	memberScoreLabel: '점수',
	weeklyScoreLabel: '주간',
	monthlyScoreLabel: '월간',
	scoreUnit: '점',
	teamAverageLabel: '팀 평균',
	memberScrollHint: '{count}명 전체 · 목록 안에서 스크롤',
	currentWeekTrend: '이번 주',
	previousWeekTrend: '지난 주',
	currentMonthTrend: '이번 달',
	previousMonthTrend: '지난 달',
	monthlyDayLabelTemplate: '{day}일'
};

const sectionLabels: TaskReportSectionLabels = {
	weeklyStatus: { title: '주간 상태', description: '' },
	memberDistance: { title: '구성원 점수', description: '' },
	weeklyDistanceTrend: { title: '주간 통계', description: '' },
	monthlyDistanceTrend: { title: '월간 통계', description: '' },
	businessDistance: { title: '사업별 업무', description: '' }
};

const definitions = { categories: ['샘플거리', '김인턴'], types: ['구현', '회의', '검증', '문서'] };

const emptyDays = ['06-01', '06-02', '06-03', '06-04', '06-05', '06-06', '06-07'].map((day) => ({
	date: `2026-${day}`,
	distanceKm: 0,
	types: []
}));

const emptyReport: TaskReport = {
	weekCode: '26W23',
	weekStart: '2026-06-01',
	weekEnd: '2026-06-07',
	averageScore: 0,
	people: [],
	days: emptyDays,
	businesses: [],
	weeklyTrend: { currentKm: [0, 0, 0, 0, 0, 0, 0], previousKm: [0, 0, 0, 0, 0, 0, 0] },
	monthlyTrend: { currentKm: Array.from({ length: 30 }, () => 0), previousKm: Array.from({ length: 31 }, () => 0) },
	sizes: []
};

function scored(personID: string, name: string, score: number, weeklyScore: number, monthlyScore: number) {
	return { personID, name, score, weeklyScore, monthlyScore, weeklyDistancesKm: [0, 0, 0, 0, 0], monthlyDistancesKm: [0, 0, 0, 0, 0] };
}

const report: TaskReport = {
	...emptyReport,
	averageScore: 140,
	people: [
		scored('member-kim', '김예시', 144, 115, 173),
		scored('member-park', '박예시', 135, 155, 115),
		scored('member-choi', '최견본', 0, 0, 0)
	],
	days: emptyDays.map((day, index) => {
		if (index === 0) return { ...day, distanceKm: 5, types: [{ name: '구현', distanceKm: 5 }] };
		if (index === 2) return { ...day, distanceKm: 2, types: [{ name: '회의', distanceKm: 2 }] };
		return day;
	}),
	businesses: [{ name: '샘플거리', distanceKm: 5 }, { name: '김인턴', distanceKm: 2 }],
	weeklyTrend: { currentKm: [0, 7, 10, 10, 15, 18, 18], previousKm: [0, 3, 6, 8, 8, 11, 11] }
};

function sectionsOf(answered: TaskReport, copy = koreanReportCopy) {
	return buildTaskReportSections(answered, { emptyLabel: '이번 주 데이터 없음', sectionLabels, copy, definitions });
}

describe('buildTaskReportSections', () => {
	test('shows the days of the week by type', () => {
		const { weeklyStatus } = sectionsOf(report);

		expect(weeklyStatus.total).toBe(7);
		expect(weeklyStatus.rows.map((row) => row.label)).toEqual(['월', '화', '수', '목', '금', '토', '일']);
		expect(weeklyStatus.rows.map((row) => row.total)).toEqual([5, 0, 2, 0, 0, 0, 0]);
		expect(weeklyStatus.rows[0].segments).toEqual([{ label: '구현', value: 5, percent: 100, tone: 'type', colorIndex: 0 }]);
		expect(weeklyStatus.items.map((item) => [item.label, item.value, item.colorIndex])).toEqual([['구현', 5, 0], ['회의', 2, 1]]);
	});

	test('shows everyone with the score they were answered, zero included', () => {
		const { memberDistance } = sectionsOf(report);

		expect(memberDistance.averageValue).toBe(140);
		expect(memberDistance.rows.map((row) => [row.personID, row.label, row.total, row.summary])).toEqual([
			['member-kim', '김예시', 144, '주간 115점 · 월간 173점'],
			['member-park', '박예시', 135, '주간 155점 · 월간 115점'],
			['member-choi', '최견본', 0, '주간 0점 · 월간 0점']
		]);
		expect(memberDistance.rows[0].percent).toBe(52);
	});

	test('draws this week against the last one', () => {
		const { weeklyDistanceTrend } = sectionsOf(report);

		expect(weeklyDistanceTrend.total).toBe(18);
		expect(weeklyDistanceTrend.alertValue).toBe(7);
		expect(weeklyDistanceTrend.trend).toMatchObject({
			labels: ['월', '화', '수', '목', '금', '토', '일'],
			currentLabel: '이번 주',
			previousLabel: '지난 주',
			currentValues: [0, 7, 10, 10, 15, 18, 18]
		});
	});

	test('holds a shorter month at its total beside a longer one', () => {
		const longer = Array.from({ length: 31 }, (_, index) => index);
		const { monthlyDistanceTrend } = sectionsOf({ ...report, monthlyTrend: { currentKm: Array.from({ length: 28 }, () => 40), previousKm: longer } });

		expect(monthlyDistanceTrend.trend.labels.at(-1)).toBe('31');
		expect(monthlyDistanceTrend.trend.currentValues.slice(27)).toEqual([40, 40, 40, 40]);
		expect(monthlyDistanceTrend.alertValue).toBe(10);
		expect(monthlyDistanceTrend.trend.labelTemplate).toBe('{day}일');
	});

	test('shows the businesses in the order the company registered them', () => {
		const { businessDistance } = sectionsOf({ ...report, businesses: [...report.businesses].reverse() });

		expect(businessDistance.total).toBe(7);
		expect(businessDistance.items.map((item) => [item.label, item.value])).toEqual([['샘플거리', 5], ['김인턴', 2]]);
		expect(businessDistance.items[0]).toMatchObject({ tone: 'business', percent: 71 });
	});

	test('files unlabelled work under the word for other, with a label of the same name', () => {
		const { businessDistance } = sectionsOf({ ...report, businesses: [{ name: '', distanceKm: 3 }, { name: '기타', distanceKm: 1 }] });

		expect(businessDistance.items.map((item) => [item.label, item.value])).toEqual([['기타', 4]]);
	});

	test('keeps empty sections explicit when nothing was completed', () => {
		const sections = sectionsOf(emptyReport);

		expect(sections.weeklyStatus.rows).toHaveLength(7);
		expect(sections.weeklyStatus.rows.every((row) => row.total === 0 && row.segments.length === 0)).toBe(true);
		expect(sections.weeklyStatus.emptyLabel).toBe('이번 주 데이터 없음');
		expect(sections.memberDistance.total).toBe(0);
		expect(sections.weeklyDistanceTrend.total).toBe(0);
		expect(sections.businessDistance.maxValue).toBe(1);
	});
});
