import type { TaskReport } from '$lib/task/task-report-contract';
import { buildBusinessDistanceSection } from './task-business-distance-section';
import { buildMemberScoreSection } from './task-member-score-section';
import { buildTrendSection } from './task-trend-section';
import { buildWeeklyTypeDistanceSection } from './task-weekly-type-distance-section';
import type { TaskReportOptions, TaskReportSections } from './task-report-types';

export type {
	TaskBusinessDistanceSection,
	TaskChartSection,
	TaskDailyTypeDistanceSection,
	TaskMemberScoreSection,
	TaskReportChartKind,
	TaskReportCopy,
	TaskReportDefinitions,
	TaskReportItem,
	TaskReportOptions,
	TaskReportRow,
	TaskReportSection,
	TaskReportSectionID,
	TaskReportSectionLabel,
	TaskReportSectionLabels,
	TaskReportSections,
	TaskReportSegment,
	TaskReportTone,
	TaskTrendSection
} from './task-report-types';

export function buildTaskReportSections(report: TaskReport, options: TaskReportOptions): TaskReportSections {
	const { emptyLabel, copy, definitions, sectionLabels } = options;
	return {
		weeklyStatus: buildWeeklyTypeDistanceSection({
			id: 'weeklyStatus',
			labels: sectionLabels.weeklyStatus,
			emptyLabel,
			copy,
			days: report.days,
			definitions
		}),
		memberDistance: buildMemberScoreSection({
			id: 'memberDistance',
			labels: sectionLabels.memberDistance,
			emptyLabel,
			copy,
			people: report.people,
			averageScore: report.averageScore
		}),
		weeklyDistanceTrend: buildTrendSection({
			id: 'weeklyDistanceTrend',
			labels: sectionLabels.weeklyDistanceTrend,
			emptyLabel,
			copy,
			trend: report.weeklyTrend
		}),
		monthlyDistanceTrend: buildTrendSection({
			id: 'monthlyDistanceTrend',
			labels: sectionLabels.monthlyDistanceTrend,
			emptyLabel,
			copy,
			trend: report.monthlyTrend
		}),
		businessDistance: buildBusinessDistanceSection({
			id: 'businessDistance',
			labels: sectionLabels.businessDistance,
			emptyLabel,
			copy,
			businesses: report.businesses,
			definitions
		})
	};
}
