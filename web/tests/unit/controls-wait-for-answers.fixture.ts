import { mock } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile, compileModule } from 'svelte/compiler';
import { Window } from 'happy-dom';
import type { TaskRunSummary } from '../../src/routes/runs/runs-api';

type HostAnswer = { status: number; body: unknown };

const browserWindow = new Window({ url: 'http://localhost/example-co/runs' });
for (const name of Object.getOwnPropertyNames(browserWindow)) {
	if (name in globalThis) continue;
	Object.defineProperty(globalThis, name, { value: Reflect.get(browserWindow, name), configurable: true, writable: true });
}
Object.assign(globalThis, { window: browserWindow, document: browserWindow.document, Event: browserWindow.Event });
Bun.plugin({ name: 'svelte', setup(build) {
	build.onLoad({ filter: /\.svelte$/ }, ({ path }) => ({ contents: compile(readFileSync(path, 'utf8'), { filename: path, generate: 'client' }).js.code, loader: 'js' }));
	build.onLoad({ filter: /\.svelte\.(js|ts)$/ }, ({ path }) => ({ contents: compileModule(new Bun.Transpiler({ loader: path.endsWith('.ts') ? 'ts' : 'js' }).transformSync(readFileSync(path, 'utf8')), { filename: path, generate: 'client' }).js.code, loader: 'js' }));
} });

let answerHost: (capability: string, body: Record<string, unknown>) => Promise<HostAnswer> = async () => ({ status: 503, body: {} });
let answerTool: (name: string) => Promise<unknown> = async () => ({});
mock.module('$app/environment', () => ({ browser: true, building: false, dev: false, version: 'fixture' }));
mock.module('$app/navigation', () => ({ goto: async () => {}, refreshAll: async () => {}, invalidateAll: async () => {} }));
mock.module('$app/state', () => ({ page: { data: { workspaceScope: 'example-co' }, params: { id: 'run-1' }, url: new URL('http://localhost/example-co/runs') } }));
mock.module('$lib/supabase', () => ({ isSupabaseConfigured: () => true, supabase: () => ({ auth: { onAuthStateChange: () => {} } }) }));
mock.module('$lib/host-bridge', () => ({ callCompanyApp: ({ capability, body }: { capability: string; body?: Record<string, unknown> }) => answerHost(capability, body ?? {}) }));
mock.module('$lib/public-api-call', () => ({ invokeTool: (name: string) => answerTool(name) }));

mock.module('$lib/components/person-name-cell.svelte', () => ({ default: () => {} }));
mock.module('svelte-sonner', () => ({ toast: { success: () => {}, error: () => {} } }));

const { flushSync, mount, unmount } = await import('svelte');
const { default: Harness } = await import('./controls-wait-for-answers-harness.fixture.svelte');
const { confirmationRequestedEventName, waitingApprovalStatus } = await import('../../src/routes/runs/runs-api');
const target = document.createElement('div');
document.body.appendChild(target);

async function settle(): Promise<void> {
	for (let turn = 0; turn < 5; turn += 1) {
		await new Promise((resolve) => setTimeout(resolve, 0));
		flushSync();
	}
}

function buttonNamed(name: string): HTMLButtonElement {
	const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent ?? '').trim() === name);
	if (!found) throw new Error(`no button named ${name} in ${document.body.textContent}`);
	return found;
}

async function press(name: string): Promise<void> {
	buttonNamed(name).click();
	await settle();
}

function isPressable(name: string): boolean {
	return !buttonNamed(name).disabled;
}

function shows(words: string): boolean {
	return document.body.textContent?.includes(words) ?? false;
}

function heldAnswer<Value>(): { answer: Promise<Value>; release: (value: Value) => void } {
	const { promise, resolve } = Promise.withResolvers<Value>();
	return { answer: promise, release: resolve };
}

const waitingRun: TaskRunSummary = { taskRunID: 'run-1', status: waitingApprovalStatus, requesterDisplayName: '이샘플', prompt: '회의실을 예약해줘', createdAt: '2026-10-06T03:00:00Z', updatedAt: '2026-10-06T03:00:00Z' };

function detailAsking(question: string): HostAnswer {
	return { status: 200, body: { taskRun: waitingRun, taskEvents: [{ name: confirmationRequestedEventName, body: JSON.stringify({ userFacingMessage: question }) }] } };
}

function hostAsking(readDetail: () => Promise<HostAnswer>) {
	return async (capability: string): Promise<HostAnswer> => {
		if (capability === 'person.runs.list') return { status: 200, body: { taskRuns: [waitingRun] } };
		if (capability === 'person.runs.detail') return readDetail();
		return { status: 200, body: { taskRunID: waitingRun.taskRunID, status: waitingApprovalStatus } };
	};
}

async function approvals() {
	answerHost = hostAsking(async () => detailAsking('First question'));
	const component = mount(Harness, { target, props: { screen: 'approvals' } });
	await settle();
	const shownQuestion = shows('First question') && isPressable('이번만 승인');

	const second = heldAnswer<HostAnswer>();
	answerHost = hostAsking(() => second.answer);
	await press('새로고침');
	const rememberedQuestion = { isShown: shows('First question'), isPressable: isPressable('이번만 승인') };
	second.release(detailAsking('Second question'));
	await settle();
	const secondQuestion = shows('Second question') && isPressable('이번만 승인');

	const third = heldAnswer<HostAnswer>();
	answerHost = hostAsking(() => third.answer);
	await press('이번만 승인');
	await press('새로고침');
	const unreadQuestion = { approve: isPressable('이번만 승인'), reject: isPressable('거절') };
	third.release({ status: 503, body: {} });
	await settle();
	const refusedQuestion = { approve: isPressable('이번만 승인'), reject: isPressable('거절') };
	await unmount(component);
	return { shownQuestion, rememberedQuestion, secondQuestion, unreadQuestion, refusedQuestion };
}

async function runDetail() {
	answerHost = hostAsking(async () => detailAsking('First question'));
	const component = mount(Harness, { target, props: { screen: 'runDetail' } });
	await settle();
	const shownQuestion = shows('First question') && isPressable('이번만 승인');
	const next = heldAnswer<HostAnswer>();
	answerHost = hostAsking(() => next.answer);
	await press('이번만 승인');
	const afterDeciding = isPressable('이번만 승인');
	next.release({ status: 503, body: {} });
	await settle();
	const afterRefusedRead = isPressable('이번만 승인');
	await unmount(component);
	return { shownQuestion, afterDeciding, afterRefusedRead };
}

async function schedules() {
	const { setCachedScheduleList } = await import('../../src/routes/memory/memory-cache');
	const schedule = { taskScheduleID: 'schedule-1', name: '주간 회고', executionMode: 'agent', kind: 'interval', intervalSecond: 3600 };
	setCachedScheduleList('example-co', { schedules: [schedule], totalCount: 1, pageSize: 15 });
	const first = heldAnswer<HostAnswer>();
	answerHost = () => first.answer;
	const component = mount(Harness, { target, props: { screen: 'schedules' } });
	await settle();
	const remembered = { isShown: shows('주간 회고'), canEdit: isPressable('수정'), canDelete: isPressable('삭제') };
	first.release({ status: 503, body: {} });
	await settle();
	const refused = { isShown: shows('주간 회고'), canEdit: isPressable('수정') };
	answerHost = async () => ({ status: 200, body: { schedules: [schedule], totalCount: 1, page: 1, pageSize: 15 } });
	await press('새로고침');
	const answered = { isShown: shows('주간 회고'), canEdit: isPressable('수정') };
	await unmount(component);
	return { remembered, refused, answered };
}

async function shareLinks() {
	const link = { id: '30000000-0000-4000-8000-000000000001', circleID: 'investor', label: '예시 투자사', canDownload: false, createdAt: '2026-10-06T03:00:00Z', expiresAt: '2999-01-01T00:00:00Z', revokedAt: null };
	let hasCircles = false;
	answerTool = async (name) => {
		if (name === 'dataroom_links_get') return { links: [link], shareableCircleIDs: ['investor'], downloadableCircleIDs: [] };
		if (name !== 'circle_list') return {};
		if (!hasCircles) throw new Error('circles refused');
		return { circles: [{ id: 'investor', name: '투자사', isDefault: true, readableCategories: [], memberIDs: [], channelName: null, channelID: null }] };
	};
	const component = mount(Harness, { target, props: { screen: 'shareLinks' } });
	await settle();
	await press('공유');
	const isRefusalShown = shows('데이터룸 요청을 처리하지 못했습니다.');
	hasCircles = true;
	await press('링크 파기');
	const result = { isRefusalShown, skeletons: document.querySelectorAll('[role=dialog] [data-slot=skeleton]').length, canCreate: isPressable('링크 만들기') };
	await unmount(component);
	return result;
}

async function runCosts() {
	const { setCachedRuns } = await import('../../src/routes/runs/runs-cache');
	const costedRun = { ...waitingRun, taskRunID: 'run-2', llmCostUSD: 1.5, llmCallCount: 3 };
	setCachedRuns('example-co', { taskRuns: [waitingRun, costedRun], totalTaskRunCount: 2, dailyCostSummaries: [], dailyCostScope: undefined });
	const listed = { taskRuns: [waitingRun, costedRun], totalCount: 2 };
	const dailyCostSummaries = [{ date: '2026-10-06', costUSD: 1.5, taskRunCount: 1, llmCallCount: 3 }];
	const costs = heldAnswer<void>();
	answerHost = async (_capability, body) => {
		if (!body.includeCost) return { status: 200, body: listed };
		await costs.answer;
		return { status: 200, body: body.includeTotal ? { ...listed, dailyCostSummaries } : listed.taskRuns };
	};
	const component = mount(Harness, { target, props: { screen: 'runs' } });
	await settle();
	const costCells = () => [...target.querySelectorAll('tbody tr')].map((row) => {
		const cell = row.querySelectorAll('td')[2];
		return cell.querySelector('[data-slot=skeleton]') ? 'pending' : (cell.textContent ?? '').trim();
	});
	const remembered = costCells();
	costs.release();
	await settle();
	const answered = costCells();
	const isDailyCostShown = shows('날짜별 비용');
	await unmount(component);
	return { remembered, answered, isDailyCostShown };
}

const scenarios: Record<string, () => Promise<unknown>> = { approvals, runDetail, schedules, shareLinks, runCosts };
console.log(JSON.stringify(await scenarios[process.argv[2]]()));
process.exit(0);
