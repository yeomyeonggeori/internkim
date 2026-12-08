import { browser } from '$app/environment';
import { projectURL } from '$lib/supabase';
import { supabaseMember } from '$lib/supabase-session';
import { fetchTaskState, taskStateDependency, mergeTaskSummary, taskWeeklySummaryOf } from './task-api';
import { taskAccountScope } from '$lib/task/task-account-scope';
import { taskStatePreview } from '$lib/task/task-state';
import { ToolRefused } from '$lib/public-api-call';
import { lastSeenTask } from './task-last-seen';
import { taskSnapshotGeneration } from './task-snapshot-storage';
import { taskWeekForCode } from '$lib/task/task-week-code';
import { taskWindowKey } from '$lib/task/task-window';
import { localDateISO } from './task-roadmap-model';
import { rememberedTaskView } from './task-view-memory';
import { taskViewWindow } from './task-view-window';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, depends, url }) => {
	depends(taskStateDependency);
	const { session } = await parent();
	if (!browser || !session?.authenticated) return { taskRead: null, taskPreviewRead: null, taskScope: '', lastTask: null };
	const member = await supabaseMember();
	if (!member.companyID || !member.memberID) return { taskRead: null, taskPreviewRead: null, taskScope: '', lastTask: null };
	const taskScope = taskAccountScope(member, projectURL());
	const taskReadGeneration = taskSnapshotGeneration();
	const taskWeek = taskWeekForCode(url.searchParams.get('week') ?? '', new Date());
	const remembered = rememberedTaskView(localDateISO(new Date()));
	const taskWindow = taskViewWindow({ tab: remembered.tab, week: taskWeek, roadmapStartISO: remembered.roadmapStartISO });
	const cached = lastSeenTask(taskScope, taskWindow);
	const lastTask = cached.state ? { ...cached, summary: mergeTaskSummary(cached.state, taskWeeklySummaryOf(cached.state, taskWeek.code)) } : cached;
	const taskRead = fetchTaskState(taskScope, taskWindow).then(
		(state) => ({ state, error: '', denied: false }),
		(error: unknown) => ({ state: null, error: error instanceof Error ? error.message : String(error), denied: error instanceof ToolRefused && (error.status === 401 || error.status === 403) })
	);
	const taskViewer = { memberID: member.memberID, email: session.email, name: member.name, isAdmin: member.role === 'admin' };
	const taskPreviewRead = taskStatePreview(taskScope, taskViewer, taskWindow).catch(() => null);
	return { taskRead, taskPreviewRead, taskScope, taskReadGeneration, taskWeek, taskWindowKey: taskWindowKey(taskWindow), taskViewer, lastTask };
};
