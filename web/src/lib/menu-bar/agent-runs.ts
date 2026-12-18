import type { TaskRunSummary } from '../../routes/runs/runs-api';
import { bareIDOf } from '$lib/messenger/agent-work';

export type AgentRunKind = 'working' | 'needs_you' | 'done' | 'failed';

export type AgentRunRow = {
	taskRunID: string;
	title: string;
	kind: AgentRunKind;
	detail: string;
	startedAt: string | undefined;
	updatedAt: string | undefined;
	conversationID: string | undefined;
	replyTargetID: string | undefined;
};

export type AgentRunView = {
	now: Date;
};

const finishedShownForMilliseconds = 24 * 60 * 60 * 1000;

export const runsShownAtMost = 5;

const kindRank: Record<AgentRunKind, number> = { working: 0, needs_you: 1, done: 2, failed: 2 };

const kindByStatus: Record<string, AgentRunKind> = {
	running: 'working',
	planned: 'working',
	waiting_user_input: 'needs_you',
	waiting_approval: 'needs_you',
	completed: 'done',
	failed: 'failed',
	interrupted: 'failed',
	blocked: 'failed'
};

export function hasOneRequester(runs: TaskRunSummary[]): boolean {
	return new Set(runs.map((run) => run.requesterPersonID ?? '')).size <= 1;
}

export function isAnyRunWorking(runs: TaskRunSummary[]): boolean {
	return runs.some((run) => kindByStatus[run.status] === 'working');
}

export function isFinished(row: Pick<AgentRunRow, 'kind'>): boolean {
	return row.kind === 'done' || row.kind === 'failed';
}

export function agentRunRowsOf(runs: TaskRunSummary[], view: AgentRunView): AgentRunRow[] {
	const rows = runs
		.flatMap((run) => rowOf(run, view))
		.filter((row) => isListed(row, view))
		.sort(byKindThenRecency);
	const unfinished = rows.filter((row) => !isFinished(row));
	const finished = rows.filter(isFinished);
	return [...unfinished, ...finished.slice(0, Math.max(0, runsShownAtMost - unfinished.length))];
}

function firstLineOf(text: string | undefined): string {
	return (text ?? '').split('\n').map((line) => line.trim()).find((line) => line !== '') ?? '';
}

function rowOf(run: TaskRunSummary, view: AgentRunView): AgentRunRow[] {
	const kind = kindByStatus[run.status];
	if (!kind) return [];
	const conversationID = run.originConversationID ? bareIDOf(run.originConversationID) : undefined;
	return [
		{
			taskRunID: run.taskRunID,
			title: firstLineOf(run.prompt),
			kind,
			detail: kind === 'working' ? '' : firstLineOf(run.result),
			startedAt: run.createdAt,
			updatedAt: run.updatedAt,
			conversationID,
			replyTargetID: run.originReplyTargetID
		}
	];
}

function isListed(row: AgentRunRow, view: AgentRunView): boolean {
	if (!isFinished(row)) return true;
	const updatedAt = Date.parse(row.updatedAt ?? '');
	return Number.isFinite(updatedAt) && view.now.getTime() - updatedAt < finishedShownForMilliseconds;
}

function byKindThenRecency(left: AgentRunRow, right: AgentRunRow): number {
	const byKind = kindRank[left.kind] - kindRank[right.kind];
	if (byKind !== 0) return byKind;
	return (right.updatedAt ?? '').localeCompare(left.updatedAt ?? '');
}
