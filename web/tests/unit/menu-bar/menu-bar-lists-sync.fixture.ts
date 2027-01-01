import { mock } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compileModule } from 'svelte/compiler';
import { Window } from 'happy-dom';
import type { MenuBarSections } from '../../../src/lib/native-shell/menu-bar-lists';
import type { TaskEvent, TaskRunSummary } from '../../../src/routes/runs/runs-api';

const scenario = process.argv[2];
const browser = new Window();
for (const name of Object.getOwnPropertyNames(browser)) {
	if (name in globalThis) continue;
	Object.defineProperty(globalThis, name, { value: Reflect.get(browser, name), configurable: true, writable: true });
}
Object.assign(globalThis, { window: browser, document: browser.document, localStorage: browser.localStorage });

Bun.plugin({
	name: 'svelte',
	setup(build) {
		build.onLoad({ filter: /\.svelte\.(js|ts)$/ }, ({ path }) => ({
			contents: compileModule(new Bun.Transpiler({ loader: path.endsWith('.ts') ? 'ts' : 'js' }).transformSync(readFileSync(path, 'utf8')), { filename: path, generate: 'client' }).js.code,
			loader: 'js'
		}));
	}
});

const now = Date.now();
const minutesAgo = (minutes: number): string => new Date(now - minutes * 60_000).toISOString();

const workingRun: TaskRunSummary = { taskRunID: 'run-working', status: 'running', requesterPersonID: 'person-1', prompt: '시장 조사', createdAt: minutesAgo(3), updatedAt: minutesAgo(1), originConversationID: 'conversation-3' };
const agentConversationID = 'agent-dm-1';
const stoppedRunIDs: string[] = [];
let listedRuns: TaskRunSummary[] = [
	...(scenario === 'stop-working' ? [workingRun] : []),
	...(scenario === 'open-assistant-session'
		? [{ taskRunID: 'run-assistant', status: 'completed', requesterPersonID: 'person-1', prompt: '일정 요약', updatedAt: minutesAgo(4), originConversationID: `buzz:${agentConversationID}`, originReplyTargetID: `buzz:${agentConversationID}:session-root-1` }]
		: []),
	{ taskRunID: 'run-done', status: 'completed', requesterPersonID: 'person-1', prompt: '주간 보고서 정리', updatedAt: minutesAgo(5), originConversationID: 'conversation-1', originReplyTargetID: scenario === 'open-detail-refused' ? 'buzz:conversation-1:request-1' : undefined },
	{ taskRunID: 'run-asking', status: 'waiting_user_input', requesterPersonID: 'person-1', prompt: '회의록 확인', updatedAt: minutesAgo(2), originConversationID: 'conversation-2' }
];
const answeredEvents: TaskEvent[] = [
	{ name: 'agent.task_launched', body: JSON.stringify({ sourceReference: 'buzz:buzz:conversation-1:request-1' }) },
	{ name: 'connector.reply.sent', body: JSON.stringify({ replyKind: 'progress', dispatchID: 'progress-1' }) },
	{ name: 'connector.reply.sent', body: JSON.stringify({ replyKind: 'success', dispatchID: 'answer-1' }) }
];
const slowRunID = 'run-done';
const slowReadMilliseconds = 40;
const readsSlowly = scenario === 'open-latest-click' || scenario === 'open-then-stop';
const openedPaths: string[] = [];
const appHandlers = new Map<string, (payload: unknown) => void>();
const sentSections: MenuBarSections[] = [];

mock.module('$app/environment', () => ({ browser: true, building: false, dev: false, version: '' }));
mock.module('$app/state', () => ({ page: { url: new URL('http://localhost/example-co') } }));
mock.module('$app/navigation', () => ({
	goto: async (path: string) => {
		openedPaths.push(path);
	}
}));
mock.module('$lib/company/company-settings', () => ({ companyTimeZone: async () => 'Asia/Seoul' }));
mock.module('$lib/components/channel/channel-api', () => ({ ensureAgentConversation: async () => agentConversationID }));
mock.module('$lib/messenger/conversation-list.svelte', () => ({
	conversationList: {
		conversations: [{ id: agentConversationID, kind: 'dm', isWithTheAgent: true }]
	}
}));
mock.module('$lib/messenger/unread-total.svelte', () => ({ messengerUnread: { total: 0, follow: () => {} } }));
mock.module('$lib/host-bridge', () => ({
	onCompanyEvent: () => () => {}
}));
mock.module('../../../src/routes/runs/runs-api', () => ({
	fetchTaskRuns: async () => ({ taskRuns: listedRuns }),
	fetchTaskDetail: async (taskRunID: string) => {
		if (scenario === 'open-detail-refused') throw new Error('the company computer is away');
		if (readsSlowly && taskRunID === slowRunID) await new Promise((resolve) => setTimeout(resolve, slowReadMilliseconds));
		return { taskRun: { taskRunID, status: 'completed' }, taskEvents: scenario === 'open-answered' ? answeredEvents : [] };
	}
}));
mock.module('../../../src/lib/menu-bar/stop-run', () => ({
	stopRun: async (taskRunID: string) => {
		stoppedRunIDs.push(taskRunID);
		listedRuns = listedRuns.filter((run) => run.taskRunID !== taskRunID);
		return { taskRunID, isStopped: true };
	}
}));
const emptyRead = { state: 'listed', items: [], read: async () => {}, forget: () => {} };
mock.module('../../../src/lib/menu-bar/my-work-read', () => ({ menuBarWork: emptyRead }));
mock.module('../../../src/lib/menu-bar/upcoming-events-read', () => ({ menuBarEvents: emptyRead }));

const { flushSync } = await import('svelte');
const { keepMenuBarListsInStep } = await import('../../../src/lib/menu-bar/menu-bar-lists-sync.svelte');

async function settled(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 5));
	flushSync();
	await new Promise((resolve) => setTimeout(resolve, 5));
}

function shownRunIDs(): string[] {
	const latest = sentSections.at(-1);
	return latest?.sections.find((section) => section.id === 'runs')?.rows.map((row) => row.id) ?? [];
}

const events = {
	listen: async (event: string, handler: (payload: unknown) => void) => {
		appHandlers.set(event, handler);
		return () => appHandlers.delete(event);
	},
	emit: async (event: string, payload: unknown) => {
		if (event === 'menu-bar://sections') sentSections.push(JSON.parse(JSON.stringify(payload)));
	}
};

function tellPage(event: string, payload: unknown): void {
	const handler = appHandlers.get(event);
	if (!handler) throw new Error(`the page is not listening for ${event}`);
	handler(payload);
}

if (scenario === 'open-finished') {
	keepMenuBarListsInStep(events, { workspaceScope: 'sample-scope', companySlug: 'samplecompany' });
	await settled();
	const before = shownRunIDs();
	tellPage('menu-bar://open', { section: 'runs', rowID: 'run-done' });
	await settled();
	const afterOpen = shownRunIDs();
	tellPage('menu-bar://state-requested', null);
	await settled();
	const afterReread = shownRunIDs();
	console.log(JSON.stringify({ before, afterOpen, afterReread, openedPaths }));
}

if (scenario === 'open-answered' || scenario === 'open-detail-refused') {
	keepMenuBarListsInStep(events, { workspaceScope: 'sample-scope', companySlug: 'samplecompany' });
	await settled();
	console.warn = () => {};
	tellPage('menu-bar://open', { section: 'runs', rowID: 'run-done' });
	await settled();
	console.log(JSON.stringify({ afterOpen: shownRunIDs(), openedPaths }));
}

async function slowReadFinished(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, slowReadMilliseconds * 2));
	await settled();
}

if (scenario === 'open-latest-click') {
	keepMenuBarListsInStep(events, { workspaceScope: 'sample-scope', companySlug: 'samplecompany' });
	await settled();
	tellPage('menu-bar://open', { section: 'runs', rowID: slowRunID });
	tellPage('menu-bar://open', { section: 'runs', rowID: 'run-asking' });
	await slowReadFinished();
	console.log(JSON.stringify({ openedPaths }));
}

if (scenario === 'open-then-stop') {
	const stop = keepMenuBarListsInStep(events, { workspaceScope: 'sample-scope', companySlug: 'samplecompany' });
	await settled();
	tellPage('menu-bar://open', { section: 'runs', rowID: slowRunID });
	stop();
	await slowReadFinished();
	console.log(JSON.stringify({ openedPaths }));
}

if (scenario === 'open-assistant-session') {
	keepMenuBarListsInStep(events, { workspaceScope: 'sample-scope', companySlug: 'samplecompany' });
	await settled();
	tellPage('menu-bar://open', { section: 'runs', rowID: 'run-assistant' });
	await settled();
	console.log(JSON.stringify({ openedPaths }));
}

if (scenario === 'stop-working') {
	keepMenuBarListsInStep(events, { workspaceScope: 'sample-scope', companySlug: 'samplecompany' });
	await settled();
	const before = shownRunIDs();
	const stoppable = sentSections.at(-1)?.sections.find((section) => section.id === 'runs')?.rows.filter((row) => row.canStop).map((row) => row.id);
	tellPage('menu-bar://stop', { rowID: 'run-working' });
	await settled();
	console.log(JSON.stringify({ before, stoppable, stoppedRunIDs, after: shownRunIDs() }));
}

process.exit(0);
