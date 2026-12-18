import { companyPathOf } from '$lib/company-path';
import { bareIDOf } from '$lib/messenger/agent-work';
import type { AgentRunRow } from './agent-runs';

export function agentRunPathOf(slug: string, row: Pick<AgentRunRow, 'taskRunID' | 'conversationID'>): string {
	if (row.conversationID) return conversationPathOf(slug, row.conversationID);
	return companyPathOf(slug, `/runs/${encodeURIComponent(row.taskRunID)}`);
}

export function conversationPathOf(slug: string, conversationID: string, messageID: string | null = null): string {
	const channel = `${companyPathOf(slug, '/messenger')}?channel=${encodeURIComponent(bareIDOf(conversationID))}`;
	return messageID ? `${channel}&message=${encodeURIComponent(messageID)}` : channel;
}

export function runsPathOf(slug: string): string {
	return companyPathOf(slug, '/runs');
}

export function taskPathOf(slug: string, taskID: string): string {
	return `${companyPathOf(slug, '/task')}?task=${encodeURIComponent(taskID)}`;
}

export function taskListPathOf(slug: string): string {
	return companyPathOf(slug, '/task');
}

export function calendarPathOf(slug: string): string {
	return companyPathOf(slug, '/calendar');
}
