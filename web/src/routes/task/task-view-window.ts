import { scorePeriodCount } from '$lib/task/task-scores';
import { taskWeekDateFromISO, taskWeekDateISO, taskWeekOfDate } from '$lib/task/task-week-code';
import type { TaskWindow } from '$lib/task/task-window';
import { shiftTaskRoadmapDate } from './task-roadmap-model';
import { taskRoadmapWideDayCount } from './task-roadmap-window';
import type { TaskWeek } from './task-types';
import type { TaskViewTab } from './task-view-memory';

export type TaskView = { tab: TaskViewTab; week: TaskWeek; roadmapStartISO: string };

export function taskViewWindow(view: TaskView, today = new Date()): TaskWindow {
	switch (view.tab) {
		case 'board': return { kind: 'board', weekStartISO: view.week.startISO };
		case 'list': return { kind: 'period', fromDate: view.week.startISO, toDate: view.week.endISO };
		case 'roadmap': return { kind: 'period', fromDate: view.roadmapStartISO, toDate: shiftTaskRoadmapDate(view.roadmapStartISO, taskRoadmapWideDayCount - 1) };
		case 'report': return taskReportWindow(view.week, taskWeekOfDate(today));
	}
}

function taskReportWindow(week: TaskWeek, currentWeek: TaskWeek): TaskWindow {
	const earliestWeekStartISO = week.startISO < currentWeek.startISO ? week.startISO : currentWeek.startISO;
	const latestWeekEndISO = week.endISO > currentWeek.endISO ? week.endISO : currentWeek.endISO;
	return { kind: 'report', fromDate: firstDayOfMonthBefore(earliestWeekStartISO, scorePeriodCount - 1), toDate: latestWeekEndISO };
}

function firstDayOfMonthBefore(dateISO: string, monthCount: number): string {
	const date = taskWeekDateFromISO(dateISO) ?? new Date();
	return taskWeekDateISO(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - monthCount, 1)));
}
