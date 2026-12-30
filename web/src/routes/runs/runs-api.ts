import { adminApiFetch } from '$lib/admin-api';
import { callCompanyApp } from '$lib/host-bridge';
import { isSupabaseConfigured } from '$lib/supabase';
import { invokeTool } from '$lib/public-api-call';
import { z } from 'zod';
import { RunsReadError } from './runs-read-error';

const contentReaderSchema = z.object({
	personID: z.string(),
	displayName: z.string().optional(),
	state: z.enum(['requested', 'shared', 'declined'])
});

export type TaskRunSummary = {
	taskRunID: string;
	requesterPersonID?: string;
	requesterDisplayName?: string;
	originConversationID?: string;
	originReplyTargetID?: string;
	status: string;
	prompt?: string;
	result?: string;
	failureReason?: string;
	isContentWithheld?: boolean;
	llmCostUSD?: number;
	llmCallCount?: number;
	createdAt?: string;
	updatedAt?: string;
};

export type TaskEvent = {
	id?: string;
	name: string;
	body: string;
	createdAt?: string;
};

export type ContentReader = z.infer<typeof contentReaderSchema>;

export type TaskDetail = {
	taskRun: TaskRunSummary;
	taskEvents: TaskEvent[];
	contentReaders: ContentReader[];
	isViewersOwn?: boolean;
	canAskForContent: boolean;
};

export type TaskRunsRequest = {
	status?: string;
	limit?: number;
	offset?: number;
	includeTotal?: boolean;
	includeCost?: boolean;
	dailyCostTaskRunLimit?: number;
	requester?: 'me';
};

export type TaskRunsResponse = {
	taskRuns: TaskRunSummary[];
	totalCount?: number;
	dailyCostSummaries?: DailyCostSummary[];
	dailyCostScope?: DailyCostScope;
};

export type DailyCostSummary = {
	date: string;
	costUSD: number;
	taskRunCount: number;
	llmCallCount: number;
};

export type DailyCostScope = {
	taskRunLimit: number;
	taskRunCount: number;
	totalTaskRunCount: number;
	isTruncated: boolean;
};

export function taskRunsAPIPath(request: TaskRunsRequest = {}): string {
	const query = new URLSearchParams();
	setPositiveIntegerQuery(query, 'limit', request.limit);
	setPositiveIntegerQuery(query, 'offset', request.offset);
	setPositiveIntegerQuery(query, 'dailyCostTaskRunLimit', request.dailyCostTaskRunLimit);
	if (request.includeTotal) query.set('includeTotal', 'true');
	if (request.includeCost) query.set('includeCost', 'true');
	if (request.status) query.set('status', request.status);
	if (request.requester) query.set('requester', request.requester);
	const queryString = query.toString();
	return queryString ? `/runs/api?${queryString}` : '/runs/api';
}

export async function fetchTaskRuns(request: TaskRunsRequest = {}): Promise<TaskRunsResponse> {
	if (isSupabaseConfigured()) return readTaskRunsResponse(await askTheCompanyApp(request));

	const response = await adminApiFetch(taskRunsAPIPath(request));
	if (!response.ok) {
		throw new RunsReadError(`Task list request returned ${response.status}`, response.status);
	}
	const document: unknown = await response.json();
	return readTaskRunsResponse(document);
}

export async function deleteTaskRun(taskRunID: string): Promise<void> {
	const response = await adminApiFetch(`/runs/api/${encodeURIComponent(taskRunID)}`, {
		method: 'DELETE'
	});
	if (!response.ok) {
		throw new Error(`Task delete request returned ${response.status}`);
	}
}

export type RetryTaskRunResponse = {
	taskRunID: string;
	status: string;
};

export async function retryTaskRun(taskRunID: string): Promise<RetryTaskRunResponse> {
	const request = { taskRunID };
	const document = isSupabaseConfigured()
		? await askTheCompanyAppToRetry(request)
		: await askTheDeviceToRetry(request);
	return readRetryTaskRunResponse(document);
}

export function readRetryTaskRunResponse(document: unknown): RetryTaskRunResponse {
	const record = readRecord(document);
	if (!record || typeof record.taskRunID !== 'string' || !record.taskRunID.trim() || typeof record.status !== 'string' || !record.status.trim()) {
		throw new Error('Retry task run response was malformed');
	}
	return { taskRunID: record.taskRunID, status: record.status };
}

export async function askForRunContent(taskRunID: string): Promise<void> {
	await invokeTool('host_run_content_request', { taskRunID });
}

export async function decideOnRunContent(taskRunID: string, readerPersonID: string, isShared: boolean): Promise<void> {
	await invokeTool('host_run_content_decide', { taskRunID, readerPersonID, isShared });
}

export const waitingApprovalStatus = 'waiting_approval';
export const confirmationRequestedEventName = 'confirmation.requested';
export const approvalDecisions = ['approve', 'reject'] as const;

export type ApprovalDecision = (typeof approvalDecisions)[number];

export type ApprovalDecisionRequest = {
	taskRunID: string;
	decision: ApprovalDecision;
};

export type ApprovalOutcome = {
	taskRunID: string;
	status: string;
};

export type PendingApproval = {
	taskRun: TaskRunSummary;
	question?: string;
};

export function approvalDecisionRequestOf(taskRunID: string, decision: ApprovalDecision): ApprovalDecisionRequest {
	return { taskRunID, decision };
}

export function pendingApprovalOf(detail: TaskDetail): PendingApproval | undefined {
	if (detail.taskRun.status !== waitingApprovalStatus || detail.isViewersOwn === false) return undefined;
	return {
		taskRun: detail.taskRun,
		question: lastEventField(detail.taskEvents, confirmationRequestedEventName, 'userFacingMessage')
	};
}

function lastEventField(taskEvents: TaskEvent[], eventName: string, fieldName: string): string {
	for (let index = taskEvents.length - 1; index >= 0; index -= 1) {
		if (taskEvents[index].name !== eventName) continue;
		const body = readRecord(parseEventBody(taskEvents[index].body));
		const value = body?.[fieldName];
		if (typeof value === 'string' && value.trim()) return value.trim();
	}
	return '';
}

export async function fetchRunsWaitingForApproval(limit = 20): Promise<TaskRunSummary[]> {
	const response = await fetchTaskRuns({ status: waitingApprovalStatus, limit, requester: 'me' });
	return response.taskRuns;
}

export async function decideApproval(taskRunID: string, decision: ApprovalDecision): Promise<ApprovalOutcome> {
	const request = approvalDecisionRequestOf(taskRunID, decision);
	const document = isSupabaseConfigured()
		? await askTheCompanyAppToDecide(request)
		: await askTheDeviceToDecide(request);
	return readApprovalOutcome(document, taskRunID);
}

export function readApprovalOutcome(document: unknown, taskRunID: string): ApprovalOutcome {
	const record = readRecord(document);
	return {
		taskRunID: record && typeof record.taskRunID === 'string' ? record.taskRunID : taskRunID,
		status: record && typeof record.status === 'string' ? record.status : ''
	};
}

async function askTheDeviceToDecide(request: ApprovalDecisionRequest): Promise<unknown> {
	const response = await adminApiFetch('/runs/api/approve', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(request)
	});
	if (!response.ok) throw new Error(`Task approval request returned ${response.status}`);
	return response.json();
}

async function askTheCompanyAppToDecide(request: ApprovalDecisionRequest): Promise<unknown> {
	const answer = await callCompanyApp({ capability: 'person.runs.approve', body: { ...request } });
	if (answer.status >= 400) throw new Error(`Task approval request returned ${answer.status}`);
	return answer.body;
}

async function askTheDeviceToRetry(request: { taskRunID: string }): Promise<unknown> {
	const response = await adminApiFetch('/runs/api/retry', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(request)
	});
	if (!response.ok) throw new Error(`Task retry request returned ${response.status}`);
	return response.json();
}

async function askTheCompanyAppToRetry(request: { taskRunID: string }): Promise<unknown> {
	const answer = await callCompanyApp({ capability: 'person.runs.retry', body: request });
	if (answer.status >= 400) throw new Error(`Task retry request returned ${answer.status}`);
	return answer.body;
}

function readTaskRunsResponse(document: unknown): TaskRunsResponse {
	if (Array.isArray(document)) {
		return { taskRuns: readTaskRunSummaries(document) };
	}
	const record = readRecord(document);
	if (!record || !Array.isArray(record.taskRuns)) return { taskRuns: [] };
	return {
		taskRuns: readTaskRunSummaries(record.taskRuns),
		totalCount: typeof record.totalCount === 'number' && record.totalCount >= 0 ? Math.floor(record.totalCount) : undefined,
		dailyCostSummaries: Array.isArray(record.dailyCostSummaries) ? readDailyCostSummaries(record.dailyCostSummaries) : undefined,
		dailyCostScope: readDailyCostScope(record.dailyCostScope)
	};
}

function readTaskRunSummaries(entries: unknown[]): TaskRunSummary[] {
	return entries.flatMap((entry) => {
		const taskRun = readTaskRunSummary(entry);
		return taskRun ? [taskRun] : [];
	});
}

function setPositiveIntegerQuery(query: URLSearchParams, key: string, value: number | undefined): void {
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return;
	query.set(key, String(Math.floor(value)));
}

function readDailyCostSummaries(entries: unknown[]): DailyCostSummary[] {
	return entries.flatMap((entry) => {
		const record = readRecord(entry);
		if (!record || typeof record.date !== 'string') return [];
		return [
			{
				date: record.date,
				costUSD: readNonNegativeNumber(record.costUSD),
				taskRunCount: Math.floor(readNonNegativeNumber(record.taskRunCount)),
				llmCallCount: Math.floor(readNonNegativeNumber(record.llmCallCount))
			}
		];
	});
}

function readDailyCostScope(entry: unknown): DailyCostScope | undefined {
	const record = readRecord(entry);
	if (!record) return undefined;
	return {
		taskRunLimit: Math.floor(readNonNegativeNumber(record.taskRunLimit)),
		taskRunCount: Math.floor(readNonNegativeNumber(record.taskRunCount)),
		totalTaskRunCount: Math.floor(readNonNegativeNumber(record.totalTaskRunCount)),
		isTruncated: record.isTruncated === true
	};
}

export async function fetchTaskDetail(taskRunID: string): Promise<TaskDetail> {
	return readTaskDetail(
		isSupabaseConfigured() ? await askTheCompanyAppForDetail(taskRunID) : await askTheDeviceForDetail(taskRunID)
	);
}

export function readTaskDetail(document: unknown): TaskDetail {
	const record = readRecord(document);
	const taskRun = record ? readTaskRunSummary(record.taskRun) : undefined;
	if (!record || !taskRun) {
		throw new Error('Task detail response was malformed');
	}
	const readers = z.array(contentReaderSchema).safeParse(record.contentReaders);
	return {
		taskRun,
		taskEvents: readTaskEvents(record.taskEvents),
		contentReaders: readers.success ? readers.data : [],
		isViewersOwn: typeof record.isViewersOwn === 'boolean' ? record.isViewersOwn : undefined,
		canAskForContent: record.canAskForContent === true
	};
}

function readTaskEvents(entries: unknown): TaskEvent[] {
	if (!Array.isArray(entries)) return [];
	return entries.flatMap((entry) => {
		const record = readRecord(entry);
		if (!record || typeof record.name !== 'string') return [];
		return [
			{
				id: typeof record.taskEventID === 'string' ? record.taskEventID : undefined,
				name: record.name,
				body: typeof record.body === 'string' ? record.body : '',
				createdAt: typeof record.createdAt === 'string' ? record.createdAt : undefined
			}
		];
	});
}

export function formatCostUSD(costUSD: number): string {
	if (costUSD <= 0) return '$0';
	if (costUSD < 1) return `$${costUSD.toFixed(4)}`;
	return `$${costUSD.toFixed(2)}`;
}

export function parseEventBody(body: string): unknown {
	try {
		return JSON.parse(body);
	} catch {
		return undefined;
	}
}

function readTaskRunSummary(entry: unknown): TaskRunSummary | undefined {
	const record = readRecord(entry);
	if (!record || typeof record.taskRunID !== 'string' || typeof record.status !== 'string') {
		return undefined;
	}
	return {
		taskRunID: record.taskRunID,
		requesterPersonID: typeof record.requesterPersonID === 'string' ? record.requesterPersonID : undefined,
		requesterDisplayName: typeof record.requesterDisplayName === 'string' ? record.requesterDisplayName : undefined,
		originConversationID: typeof record.originConversationID === 'string' && record.originConversationID ? record.originConversationID : undefined,
		originReplyTargetID: typeof record.originReplyTargetID === 'string' && record.originReplyTargetID ? record.originReplyTargetID : undefined,
		status: record.status,
		prompt: typeof record.prompt === 'string' ? record.prompt : undefined,
		result: typeof record.result === 'string' ? record.result : undefined,
		failureReason: typeof record.failureReason === 'string' ? record.failureReason : undefined,
		isContentWithheld: record.isContentWithheld === true,
		llmCostUSD: typeof record.llmCostUSD === 'number' && record.llmCostUSD >= 0 ? record.llmCostUSD : undefined,
		llmCallCount: typeof record.llmCallCount === 'number' && record.llmCallCount >= 0 ? Math.floor(record.llmCallCount) : undefined,
		createdAt: typeof record.createdAt === 'string' ? record.createdAt : undefined,
		updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : undefined
	};
}

function readNonNegativeNumber(value: unknown): number {
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
	return value;
}

function readRecord(value: unknown): Record<string, unknown> | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
	return value as Record<string, unknown>;
}

async function askTheDeviceForDetail(taskRunID: string): Promise<unknown> {
	const query = new URLSearchParams({ taskRunID });
	const response = await adminApiFetch(`/runs/api/detail?${query.toString()}`);
	if (!response.ok) throw new RunsReadError(`Task detail request returned ${response.status}`, response.status);
	return response.json();
}

async function askTheCompanyAppForDetail(taskRunID: string): Promise<unknown> {
	const answer = await callCompanyApp({ capability: 'person.runs.detail', body: { taskRunID } });
	if (answer.status >= 400) throw new RunsReadError(`Task detail request returned ${answer.status}`, answer.status);
	return answer.body;
}

async function askTheCompanyApp(request: TaskRunsRequest): Promise<unknown> {
	const body: Record<string, unknown> = {};
	if (request.limit) body.limit = request.limit;
	if (request.offset) body.offset = request.offset;
	if (request.dailyCostTaskRunLimit) body.dailyCostTaskRunLimit = request.dailyCostTaskRunLimit;
	if (request.includeTotal) body.includeTotal = true;
	if (request.includeCost) body.includeCost = true;
	if (request.status) body.status = request.status;
	if (request.requester) body.requester = request.requester;

	const answer = await callCompanyApp({ capability: 'person.runs.list', body });
	if (answer.status >= 400) throw new RunsReadError(`Task list request returned ${answer.status}`, answer.status);
	return answer.body;
}
