import type { Plugin } from 'vite';
import {
	createDevAdminMockResponse,
	createDevAdminMockState,
	readRequestBody,
	shouldHandleDevAdminMockRequest,
	writeJSON,
	type DevAdminMockState,
	type DevMockRequest,
	type DevMockResponse
} from './dev-admin-mock';
import type { ContentReader, DailyCostScope, DailyCostSummary, TaskDetail, TaskEvent, TaskRunSummary } from './src/routes/runs/runs-api';

type DevTasksMockPluginOptions = {
	isEnabled: boolean;
	userEmail: string;
};

export type DevTasksMockState = DevAdminMockState & {
	taskRuns: TaskRunSummary[];
	contentReadersByRunID: Map<string, ContentReader[]>;
};

const devViewer = { personID: 'dev-person-admin', displayName: '샘플 이' };
const devColleague = { personID: 'dev-person-colleague', displayName: '예시 박' };

const taskRunStatuses = ['completed', 'completed', 'completed', 'failed', 'running', 'waiting_approval', 'blocked'] as const;
const defaultDailyCostTaskRunLimit = 500;
const maxDailyCostTaskRunLimit = 1000;
const deletableTaskRunStatuses = new Set(['completed', 'failed', 'cancelled', 'blocked']);

export function devTasksMockPlugin(options: DevTasksMockPluginOptions): Plugin {
	const state = createDevTasksMockState(options.userEmail);

	return {
		name: 'internkim-dev-tasks-mock',
		configureServer(server) {
			if (!options.isEnabled) return;

			server.middlewares.use((request, response, next) => {
				const requestURL = new URL(request.url ?? '/', 'http://localhost');
				const method = request.method ?? 'GET';
				if (!shouldHandleDevTasksMockRequest(method, requestURL.pathname)) {
					next();
					return;
				}
				readRequestBody(request, (body) => {
					const mockResponse = createDevTasksMockResponse(state, {
						method,
						pathname: requestURL.pathname,
						searchParams: requestURL.searchParams,
						body
					});
					if (!mockResponse) {
						next();
						return;
					}
					writeJSON(response, mockResponse.status, mockResponse.body);
				});
			});
		}
	};
}

export function createDevTasksMockState(userEmail: string): DevTasksMockState {
	return {
		...createDevAdminMockState(userEmail),
		taskRuns: createDevTaskRuns(),
		contentReadersByRunID: new Map([['dev-task-run-003', [{ ...devColleague, state: 'requested' }]]])
	};
}

export function createDevTasksMockResponse(
	state: DevTasksMockState,
	request: DevMockRequest
): DevMockResponse | undefined {
	if (request.method === 'GET' && request.pathname === '/runs/api') {
		return { status: 200, body: paginatedTaskRuns(state.taskRuns.map((taskRun) => asTheViewerSeesIt(state, taskRun)), request.searchParams) };
	}
	if (request.method === 'GET' && request.pathname === '/runs/api/detail') {
		return taskDetailResponse(state, request.searchParams);
	}
	if (request.method === 'DELETE' && request.pathname.startsWith('/runs/api/')) {
		return deleteTaskRunResponse(state, request.pathname);
	}
	return createDevAdminMockResponse(state, request);
}

function shouldHandleDevTasksMockRequest(method: string, pathname: string): boolean {
	if (method === 'GET' && pathname === '/runs/api') return true;
	if (method === 'GET' && pathname === '/runs/api/detail') return true;
	if (method === 'DELETE' && pathname.startsWith('/runs/api/')) return true;
	return shouldHandleDevAdminMockRequest(method, pathname);
}

function createDevTaskRuns(): TaskRunSummary[] {
	return Array.from({ length: 60 }, (_, index) => {
		const taskNumber = index + 1;
		const status = taskRunStatuses[index % taskRunStatuses.length];
		const requester = index % taskRunStatuses.length === 1 ? devColleague : devViewer;
		const updatedAt = new Date(Date.UTC(2026, 5, 17, 1, 0, 0) - index * 2 * 60 * 60 * 1000).toISOString();
		return {
			taskRunID: `dev-task-run-${String(taskNumber).padStart(3, '0')}`,
			requesterPersonID: requester.personID,
			requesterDisplayName: requester.displayName,
			status,
			prompt: `개발 확인용 작업 기록 ${taskNumber}`,
			failureReason: status === 'failed' ? 'mock failure reason for pagination check' : undefined,
			llmCostUSD: devTaskRunCostUSD(index),
			llmCallCount: devTaskRunCallCount(index),
			createdAt: updatedAt,
			updatedAt
		};
	});
}

function taskDetailResponse(state: DevTasksMockState, searchParams: URLSearchParams): DevMockResponse {
	const taskRunID = searchParams.get('taskRunID') ?? '';
	const taskRun = state.taskRuns.find((candidate) => candidate.taskRunID === taskRunID);
	if (!taskRun) return { status: 404, body: { error: 'task_run_not_found' } };
	return { status: 200, body: createDevTaskDetail(state, taskRun) };
}

export function answerDevRunContent(state: DevTasksMockState, taskRunID: string, reader: ContentReader): { taskRunID: string; state: ContentReader['state']; isChanged: boolean } {
	const others = (state.contentReadersByRunID.get(taskRunID) ?? []).filter((known) => known.personID !== reader.personID);
	state.contentReadersByRunID.set(taskRunID, [...others, reader]);
	return { taskRunID, state: reader.state, isChanged: true };
}

export function askForDevRunContent(state: DevTasksMockState, taskRunID: string) {
	return answerDevRunContent(state, taskRunID, { ...devViewer, state: 'requested' });
}

export function decideOnDevRunContent(state: DevTasksMockState, taskRunID: string, readerPersonID: string, isShared: boolean) {
	const reader = state.contentReadersByRunID.get(taskRunID)?.find((known) => known.personID === readerPersonID);
	return answerDevRunContent(state, taskRunID, { ...reader, personID: readerPersonID, state: isShared ? 'shared' : 'declined' });
}

function asTheViewerSeesIt(state: DevTasksMockState, taskRun: TaskRunSummary): TaskRunSummary {
	const isSharedWithViewer = state.contentReadersByRunID.get(taskRun.taskRunID)?.some((reader) => reader.personID === devViewer.personID && reader.state === 'shared');
	if (taskRun.requesterPersonID === devViewer.personID || isSharedWithViewer) return taskRun;
	return { ...taskRun, prompt: undefined, result: undefined, failureReason: undefined, isContentWithheld: true };
}

function deleteTaskRunResponse(state: DevTasksMockState, pathname: string): DevMockResponse {
	const taskRunID = decodeURIComponent(pathname.slice('/runs/api/'.length));
	const taskRun = state.taskRuns.find((candidate) => candidate.taskRunID === taskRunID);
	if (!taskRun) return { status: 404, body: { error: 'task_run_not_found' } };
	if (!deletableTaskRunStatuses.has(taskRun.status)) {
		return { status: 409, body: { error: 'task_run_not_deletable' } };
	}
	state.taskRuns = state.taskRuns.filter((candidate) => candidate.taskRunID !== taskRunID);
	return { status: 200, body: { status: 'deleted', taskRunID } };
}

function createDevTaskDetail(state: DevTasksMockState, taskRun: TaskRunSummary): Omit<TaskDetail, 'taskEvents'> & { taskEvents: WireTaskEvent[] } {
	const contentReaders = state.contentReadersByRunID.get(taskRun.taskRunID) ?? [];
	const isViewersOwn = taskRun.requesterPersonID === devViewer.personID;
	const isSettled = contentReaders.some((reader) => reader.personID === devViewer.personID && reader.state !== 'declined');
	return {
		contentReaders,
		isViewersOwn,
		canAskForContent: !isViewersOwn && !isSettled,
		taskRun: asTheViewerSeesIt(state, {
			...taskRun,
			updatedAt: secondsAfter(taskRun.createdAt, 11.2),
			result:
				taskRun.status === 'completed'
					? '요청한 작업을 완료했고 결과 파일 경로와 주요 변경 사항을 사용자에게 전달했습니다.'
					: taskRun.result
		}),
		taskEvents: createDevTaskEvents(taskRun)
	};
}

function secondsAfter(timestamp: string | undefined, seconds: number): string | undefined {
	if (!timestamp) return undefined;
	return new Date(Date.parse(timestamp) + seconds * 1000).toISOString();
}

function createDevTaskEvents(taskRun: TaskRunSummary): WireTaskEvent[] {
	const at = (seconds: number) => secondsAfter(taskRun.createdAt, seconds);
	const isFailed = taskRun.status === 'failed';
	return [
		taskEvent('task.created', taskRun.prompt ?? '', at(0)),
		taskEvent('llm.call', devDecisionRecord(['dev-message-001']), at(0.8), `${taskRun.taskRunID}-decision`),
		taskEvent('task.turn_input', { $part: '0'.repeat(64) }, at(1.1), `${taskRun.taskRunID}-turn-input`),
		taskEvent('agent.launch_step.result', { step: 1, status: 'launched' }, at(1.2)),
		taskEvent('llm.call', {
			kind: 'structured',
			schemaName: 'bluecollar_agent_turn_action',
			provider: 'openrouter',
			model: 'google/gemini-3.1-flash-lite',
			latencyMs: 3465,
			promptBytes: 137154,
			contentBytes: 1125,
			promptTokens: 34170,
			completionTokens: 268,
			totalTokens: 34438,
			costUSD: taskRun.llmCostUSD ?? 0.0089445,
			seed: 1234567
		}, at(4.6), `${taskRun.taskRunID}-turn`),
		taskEvent('agent.action', {
			action: 'continue',
			toolName: 'image_generate',
			toolInput: {
				prompt: '맛있는 귤이 가득 쌓여 있는 소개 이미지',
				path: '/workspace/shared/tangerine.png',
				aspectRatio: '16:9'
			},
			reason: '사용자가 이미지 생성을 요청했으므로 이미지 생성 도구를 호출합니다.'
		}, at(4.7)),
		taskEvent('tool.image_generate.requested', {
			observationID: 'obs-006',
			toolName: 'image_generate',
			input: {
				prompt: '맛있는 귤이 가득 쌓여 있는 소개 이미지',
				path: '/workspace/shared/tangerine.png'
			}
		}, at(4.8)),
		isFailed
			? taskEvent('tool.image_generate.result', {
				observationID: 'obs-012',
				tool: 'image_generate',
				output: { content: '이미지 생성 서버가 30초 안에 응답하지 않았습니다.' },
				failure: { kind: 'timeout' }
			}, at(34.8))
			: taskEvent('tool.image_generate.result', {
				observationID: 'obs-012',
				tool: 'image_generate',
				output: {
					data: {
						path: '/workspace/shared/tangerine.png',
						status: 'ok'
					}
				}
			}, at(9.3)),
		taskEvent('agent.action', {
			action: taskRun.status === 'completed' ? 'finish' : 'continue',
			message: taskRun.status === 'completed'
				? '요청하신 이미지를 만들었습니다.'
				: '작업을 계속 진행합니다.',
			goalStatus: taskRun.status === 'completed' ? 'satisfied' : 'working',
			goalSatisfied: taskRun.status === 'completed'
		}, at(11.2))
	];
}

type WireTaskEvent = Omit<TaskEvent, 'id'> & { taskEventID?: string };

function taskEvent(name: string, body: unknown, createdAt?: string, taskEventID?: string): WireTaskEvent {
	return {
		taskEventID,
		name,
		body: typeof body === 'string' ? body : JSON.stringify(body),
		createdAt
	};
}

function paginatedTaskRuns(
	taskRuns: TaskRunSummary[],
	searchParams: URLSearchParams
): TaskRunSummary[] | { taskRuns: TaskRunSummary[]; totalCount: number; dailyCostSummaries: DailyCostSummary[]; dailyCostScope?: DailyCostScope } {
	const status = searchParams.get('status')?.trim();
	const filteredTaskRuns = status ? taskRuns.filter((taskRun) => taskRun.status === status) : taskRuns;
	const offset = positiveIntegerFromSearch(searchParams, 'offset', 0);
	const limit = positiveIntegerFromSearch(searchParams, 'limit', filteredTaskRuns.length);
	const shouldIncludeCost = searchParams.get('includeCost') === 'true';
	const dailyCostTaskRunLimit = dailyCostTaskRunLimitFromSearch(searchParams);
	const selectedTaskRuns = filteredTaskRuns.slice(offset, offset + limit);
	const responseTaskRuns = shouldIncludeCost ? selectedTaskRuns : selectedTaskRuns.map(taskRunWithoutCost);
	if (searchParams.get('includeTotal') === 'true') {
		const dailyCostTaskRuns = filteredTaskRuns.slice(0, dailyCostTaskRunLimit);
		return {
			taskRuns: responseTaskRuns,
			totalCount: filteredTaskRuns.length,
			dailyCostSummaries: shouldIncludeCost ? dailyCostSummaries(dailyCostTaskRuns) : [],
			dailyCostScope: shouldIncludeCost ? dailyCostScope(filteredTaskRuns.length, dailyCostTaskRuns.length, dailyCostTaskRunLimit) : undefined
		};
	}
	return responseTaskRuns;
}

function taskRunWithoutCost(taskRun: TaskRunSummary): TaskRunSummary {
	return {
		taskRunID: taskRun.taskRunID,
		requesterPersonID: taskRun.requesterPersonID,
		requesterDisplayName: taskRun.requesterDisplayName,
		isContentWithheld: taskRun.isContentWithheld,
		status: taskRun.status,
		prompt: taskRun.prompt,
		result: taskRun.result,
		failureReason: taskRun.failureReason,
		createdAt: taskRun.createdAt,
		updatedAt: taskRun.updatedAt
	};
}

function dailyCostSummaries(taskRuns: TaskRunSummary[]): DailyCostSummary[] {
	const summaryByDate = new Map<string, DailyCostSummary>();
	for (const taskRun of taskRuns) {
		const date = taskRun.createdAt?.slice(0, 10);
		if (!date) continue;
		const costUSD = taskRun.llmCostUSD ?? 0;
		const llmCallCount = taskRun.llmCallCount ?? 0;
		if (costUSD <= 0 && llmCallCount <= 0) continue;
		const summary = summaryByDate.get(date) ?? { date, costUSD: 0, taskRunCount: 0, llmCallCount: 0 };
		summary.costUSD += costUSD;
		summary.taskRunCount += 1;
		summary.llmCallCount += llmCallCount;
		summaryByDate.set(date, summary);
	}
	return [...summaryByDate.values()].sort((left, right) => right.date.localeCompare(left.date));
}

function dailyCostScope(totalTaskRunCount: number, taskRunCount: number, taskRunLimit: number): DailyCostScope {
	return {
		taskRunLimit,
		taskRunCount,
		totalTaskRunCount,
		isTruncated: taskRunCount < totalTaskRunCount
	};
}

function dailyCostTaskRunLimitFromSearch(searchParams: URLSearchParams): number {
	const limit = positiveIntegerFromSearch(searchParams, 'dailyCostTaskRunLimit', defaultDailyCostTaskRunLimit);
	if (limit <= 0) return defaultDailyCostTaskRunLimit;
	if (limit > maxDailyCostTaskRunLimit) return maxDailyCostTaskRunLimit;
	return limit;
}

function devTaskRunCostUSD(index: number): number {
	return Number((0.0012 + (index % 6) * 0.00085).toFixed(6));
}

function devTaskRunCallCount(index: number): number {
	return 1 + (index % 3);
}

function positiveIntegerFromSearch(searchParams: URLSearchParams, key: string, fallback: number): number {
	const value = Number(searchParams.get(key));
	if (!Number.isFinite(value) || value < 0) return fallback;
	return Math.floor(value);
}

function devDecisionRecord(decidedMessageIDs: string[]) {
	return {
		kind: 'decision',
		transport: 'decisions',
		model: 'z-ai/glm-5.3-flash',
		latencyMs: 812,
		costUSD: 0.00021,
		decidedMessageIDs,
		decisionAnswers: {
			'm1.target': { type: 'choice', choice: 'room', probabilities: { bot: 0.08, human: 0.21, room: 0.71 } },
			'm1.shouldRespond': { type: 'noul', noul: 0.06 },
			'm1.reaction': { type: 'choice', choice: 'react', probabilities: { react: 0.62, none: 0.38 } },
			'm1.reactionEmoji': { type: 'choice', choice: 'tada', probabilities: { tada: 0.71, thumbsup: 0.22, eyes: 0.07 } },
			'm1.duty': { type: 'choice', choice: 'none', probabilities: { none: 0.97 } }
		},
		decisionDraws: { 'm1.reaction': 0.81 }
	};
}

