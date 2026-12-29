import { z } from 'zod';
import type { TaskEvent } from '../../routes/runs/runs-api';
import { isFinished, type AgentRunRow } from './agent-runs';

export type AgentRunMessageRow = Pick<AgentRunRow, 'kind' | 'conversationID' | 'replyTargetID'>;

export const replySentEventName = 'connector.reply.sent';

export const launchEventNames: ReadonlySet<string> = new Set(['agent.task_launched', 'blueclaw.launch.origin']);

export const answerReplyKindsByPreference = ['success', 'user_notice'];

const sourceReferencePartCount = 4;

const replyTargetPartCount = 3;

const replySentBodySchema = z.object({ replyKind: z.string(), dispatchID: z.string() });

const launchBodySchema = z.object({ sourceReference: z.string() });

type ReplySent = z.infer<typeof replySentBodySchema>;

export function agentRunMessageIDOf(row: AgentRunMessageRow, events: TaskEvent[]): string | null {
	const request = agentRunRequestMessageIDOf(row, events);
	if (!isFinished(row)) return request;
	return answerMessageIDOf(events) ?? request;
}

export function listedAgentRunMessageIDOf(row: AgentRunMessageRow): string | null {
	const parts = (row.replyTargetID ?? '').split(':');
	if (parts.length !== replyTargetPartCount || parts.some((part) => part === '')) return null;
	if (parts[1] !== row.conversationID) return null;
	return parts[2];
}

function answerMessageIDOf(events: TaskEvent[]): string | null {
	const replies = events.flatMap(replySentOf);
	for (const replyKind of answerReplyKindsByPreference) {
		const latest = replies.filter((reply) => reply.replyKind === replyKind).at(-1);
		if (latest) return latest.dispatchID;
	}
	return null;
}

function replySentOf(event: TaskEvent): ReplySent[] {
	if (event.name !== replySentEventName) return [];
	const body = replySentBodySchema.safeParse(parsedJSON(event.body));
	if (!body.success || !isBareID(body.data.dispatchID)) return [];
	return [body.data];
}

export function agentRunRequestMessageIDOf(row: AgentRunMessageRow, events: TaskEvent[]): string | null {
	const launch = events.find((event) => launchEventNames.has(event.name));
	if (!launch) return null;
	const body = launchBodySchema.safeParse(parsedJSON(launch.body));
	if (!body.success) return null;
	return messageIDOfSourceReference(body.data.sourceReference, row.conversationID);
}

function messageIDOfSourceReference(sourceReference: string, conversationID: string | undefined): string | null {
	const parts = sourceReference.split(':');
	if (parts.length !== sourceReferencePartCount || parts.some((part) => part === '')) return null;
	if (parts[2] !== conversationID) return null;
	return parts[3];
}

function isBareID(value: string): boolean {
	return value !== '' && !value.includes(':');
}

function parsedJSON(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}
