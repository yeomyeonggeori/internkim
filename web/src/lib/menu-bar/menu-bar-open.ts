import type { MenuBarOpen } from '$lib/native-shell/menu-bar-lists';
import { isFinished, type AgentRunRow } from './agent-runs';
import { agentRunPathOf, calendarPathOf, runsPathOf, taskListPathOf, taskPathOf } from './menu-bar-paths';
import type { ShownMenuBarRows } from './menu-bar-sections';

export type MenuBarOpening = { path: string; openedRunID: string | null; runInConversation: AgentRunRow | null };

export function menuBarOpeningOf(request: MenuBarOpen, shown: ShownMenuBarRows, slug: string): MenuBarOpening {
	if (request.section === 'runs') {
		const row = shown.runs.find((candidate) => candidate.taskRunID === request.rowID);
		if (!row) return { path: runsPathOf(slug), openedRunID: null, runInConversation: null };
		return { path: agentRunPathOf(slug, row), openedRunID: isFinished(row) ? row.taskRunID : null, runInConversation: row.conversationID ? row : null };
	}
	if (request.section === 'work') {
		const task = shown.work.find((candidate) => candidate.taskID === request.rowID);
		return { path: task ? taskPathOf(slug, task.taskID) : taskListPathOf(slug), openedRunID: null, runInConversation: null };
	}
	return { path: calendarPathOf(slug), openedRunID: null, runInConversation: null };
}
