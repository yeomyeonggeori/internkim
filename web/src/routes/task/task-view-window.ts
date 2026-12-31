import type { TaskWindow } from '$lib/task/task-window';
import { shiftTaskRoadmapDate } from './task-roadmap-model';
import { taskRoadmapWideDayCount } from './task-roadmap-window';
import type { TaskWeek } from './task-types';
import type { TaskViewTab } from './task-view-memory';

export type TaskView = { tab: TaskViewTab; week: TaskWeek; roadmapStartISO: string };

export function taskViewWindow(view: TaskView): TaskWindow {
	switch (view.tab) {
		case 'board': return { kind: 'board', weekStartISO: view.week.startISO };
		case 'list': return { kind: 'period', fromDate: view.week.startISO, toDate: view.week.endISO };
		case 'roadmap': return { kind: 'period', fromDate: view.roadmapStartISO, toDate: shiftTaskRoadmapDate(view.roadmapStartISO, taskRoadmapWideDayCount - 1) };
		case 'report': return { kind: 'report', weekStartISO: view.week.startISO };
	}
}
