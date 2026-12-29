import { bareIDOf } from '$lib/messenger/agent-work';
import type { TaskEvent } from '../../routes/runs/runs-api';
import { agentRunMessageIDOf, agentRunRequestMessageIDOf, listedAgentRunMessageIDOf, type AgentRunMessageRow } from './agent-run-message';
import { assistantSessionPathOf, conversationPathOf } from './menu-bar-paths';
import type { MenuBarOpening } from './menu-bar-open';

export type AgentRunToLand = AgentRunMessageRow & { taskRunID: string };

export type RunEventsReader = (taskRunID: string) => Promise<TaskEvent[]>;

export type AgentConversationIDReader = () => Promise<string | null>;

export const runEventsWaitMilliseconds = 2_000;

export async function agentRunLandingMessageID(row: AgentRunToLand, readRunEvents: RunEventsReader, waitMilliseconds = runEventsWaitMilliseconds): Promise<string | null> {
	const fromEvents = await readWithTimeout(
		() => readRunEvents(row.taskRunID).then((events) => agentRunMessageIDOf(row, events)),
		waitMilliseconds,
		(failure) => console.warn('the menu bar opens the run where its list points because its events did not load', { taskRunID: row.taskRunID, failure })
	);
	return fromEvents ?? listedAgentRunMessageIDOf(row);
}

async function assistantSessionRootIDOf(row: AgentRunToLand, readRunEvents: RunEventsReader, waitMilliseconds = runEventsWaitMilliseconds): Promise<string | null> {
	const listed = listedAgentRunMessageIDOf(row);
	if (listed) return listed;
	return readWithTimeout(
		() => readRunEvents(row.taskRunID).then((events) => agentRunRequestMessageIDOf(row, events)),
		waitMilliseconds,
		(failure) => console.warn('the menu bar opens the assistant tab without a session because its events did not load', { taskRunID: row.taskRunID, failure })
	);
}

async function readWithTimeout<Result>(
	read: () => Promise<Result | null>,
	waitMilliseconds: number,
	onFailure: (failure: unknown) => void
): Promise<Result | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const givenUp = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), waitMilliseconds);
	});
	const loaded = read().catch((failure: unknown) => {
		onFailure(failure);
		return null;
	});
	try {
		return await Promise.race([loaded, givenUp]);
	} finally {
		clearTimeout(timer);
	}
}

export async function menuBarLandingPathOf(
	opening: MenuBarOpening,
	slug: string,
	readRunEvents: RunEventsReader,
	readAgentConversationID?: AgentConversationIDReader
): Promise<string> {
	if (!opening.runInConversation) return opening.path;
	const run = opening.runInConversation;
	const agentConversationID = readAgentConversationID
		? await readWithTimeout(
				readAgentConversationID,
				runEventsWaitMilliseconds,
				(failure) => console.warn('the menu bar opens the run in messenger because the assistant conversation did not load', { taskRunID: run.taskRunID, failure })
			)
		: null;
	if (agentConversationID && bareIDOf(run.conversationID) === bareIDOf(agentConversationID)) {
		const sessionRootID = await assistantSessionRootIDOf(run, readRunEvents);
		return assistantSessionPathOf(slug, sessionRootID);
	}
	const messageID = await agentRunLandingMessageID(run, readRunEvents);
	return conversationPathOf(slug, run.conversationID, messageID);
}
