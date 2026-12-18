import type { TaskEvent } from '../../routes/runs/runs-api';
import { agentRunMessageIDOf, listedAgentRunMessageIDOf, type AgentRunMessageRow } from './agent-run-message';
import { conversationPathOf } from './menu-bar-paths';
import type { MenuBarOpening } from './menu-bar-open';

export type AgentRunToLand = AgentRunMessageRow & { taskRunID: string };

export type RunEventsReader = (taskRunID: string) => Promise<TaskEvent[]>;

export const runEventsWaitMilliseconds = 2_000;

export async function agentRunLandingMessageID(row: AgentRunToLand, readRunEvents: RunEventsReader, waitMilliseconds = runEventsWaitMilliseconds): Promise<string | null> {
	const fromEvents = await messageIDFromEvents(row, readRunEvents, waitMilliseconds);
	return fromEvents ?? listedAgentRunMessageIDOf(row);
}

async function messageIDFromEvents(row: AgentRunToLand, readRunEvents: RunEventsReader, waitMilliseconds: number): Promise<string | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const givenUp = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), waitMilliseconds);
	});
	const read = readRunEvents(row.taskRunID).then(
		(events) => agentRunMessageIDOf(row, events),
		(failure: unknown) => {
			console.warn('the menu bar opens the run where its list points because its events did not load', { taskRunID: row.taskRunID, failure });
			return null;
		}
	);
	try {
		return await Promise.race([read, givenUp]);
	} finally {
		clearTimeout(timer);
	}
}

export async function menuBarLandingPathOf(opening: MenuBarOpening, slug: string, readRunEvents: RunEventsReader): Promise<string> {
	if (!opening.runInConversation) return opening.path;
	const run = opening.runInConversation;
	const messageID = await agentRunLandingMessageID(run, readRunEvents);
	return conversationPathOf(slug, run.conversationID, messageID);
}
