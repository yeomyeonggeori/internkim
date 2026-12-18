import type { MenuBarOpen } from '$lib/native-shell/menu-bar-lists';
import type { AgentRunToLand } from './agent-run-landing';
import { isFinished, type AgentRunRow } from './agent-runs';
import { agentRunPathOf, calendarPathOf, runsPathOf, taskListPathOf, taskPathOf } from './menu-bar-paths';
import type { ListedMenuBarRows } from './menu-bar-sections';

export type AgentRunInConversation = AgentRunToLand & { conversationID: string };

export type MenuBarOpening =
	| { path: string; openedRunID: string | null; runInConversation: null }
	| { openedRunID: string | null; runInConversation: AgentRunInConversation };

export function menuBarOpeningOf(request: MenuBarOpen, listed: ListedMenuBarRows, slug: string): MenuBarOpening {
	if (request.section === 'runs') {
		const row = listed.runs.find((candidate) => candidate.taskRunID === request.rowID);
		if (!row) return { path: runsPathOf(slug), openedRunID: null, runInConversation: null };
		return agentRunOpeningOf(row, slug);
	}
	if (request.section === 'work') {
		const task = listed.work.find((candidate) => candidate.taskID === request.rowID);
		return { path: task ? taskPathOf(slug, task.taskID) : taskListPathOf(slug), openedRunID: null, runInConversation: null };
	}
	return { path: calendarPathOf(slug), openedRunID: null, runInConversation: null };
}

function agentRunOpeningOf(row: AgentRunRow, slug: string): MenuBarOpening {
	const openedRunID = isFinished(row) ? row.taskRunID : null;
	const { conversationID } = row;
	if (!conversationID) return { path: agentRunPathOf(slug, row.taskRunID), openedRunID, runInConversation: null };
	return { openedRunID, runInConversation: { taskRunID: row.taskRunID, kind: row.kind, conversationID, replyTargetID: row.replyTargetID } };
}
