import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { waitForHydration } from '../support/hydration';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';
const readerExternalID = 'a'.repeat(64);
const directory = [{ id: memberID, name: '이샘플', email, messenger: { buzz: readerExternalID }, is_admin: false }];

type Conversation = { id: string; name: string; kind: 'group'; isPrivate: boolean; participantExternalIDs: string[] };

const notice: Conversation = { id: 'channel-notice', name: '공지', kind: 'group', isPrivate: false, participantExternalIDs: [readerExternalID] };
const project: Conversation = { id: 'channel-project', name: '프로젝트', kind: 'group', isPrivate: true, participantExternalIDs: [readerExternalID] };

type MessagesAnswer = (body: Record<string, unknown>) => object;

const noMessages: MessagesAnswer = () => ({ messages: [], hasMoreBefore: false });

async function signInToTheCompanyApp(page: Page, conversations: Conversation[], sockets: WebSocketRoute[], listsAsked: unknown[] = [], answerMessages = noMessages, agentExternalID = ''): Promise<void> {
	await page.addInitScript(({ memberID, email }) => {
		const issuedAt = Math.floor(Date.now() / 1000);
		const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
		localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: memberID, iat: issuedAt, exp: issuedAt + 3600 })}.fixture`, refresh_token: 'nonfunctional-fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: issuedAt + 3600, user: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }));
	}, { memberID, email });
	await page.route('http://127.0.0.1:56801/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/auth/v1/user') return route.fulfill({ json: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
		if (url.pathname !== '/rest/v1/member') return route.fulfill({ json: [] });
		if (url.searchParams.has('status')) return route.fulfill({ json: directory });
		const reader = { id: memberID, company_id: companyID, is_admin: false, name: '이샘플', messenger: { buzz: readerExternalID }, company: { slug: 'example-co', locale: 'ko' } };
		const asksForOneRow = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
		await route.fulfill({ json: asksForOneRow ? reader : [reader] });
	});
	await page.route('**/api/member/me', (route) => route.fulfill({ json: { member: { memberID } } }));
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email, isAdmin: false } }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/agent/api/**', (route) => route.fulfill({ json: {} }));
	await page.route('**/api/v1/tools/*/invoke', async (route) => {
		const name = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
		if (name.startsWith('channel_')) return route.fulfill({ json: { tool: name, result: { pinnedChannels: [], channelOrder: [] } } });
		if (name === 'notification_settings_get') return route.fulfill({ json: { tool: name, result: { categories: [], mutedConversationIDs: [] } } });
		await route.fulfill({ json: { tool: name, result: {} } });
	});
	await page.routeWebSocket('**/company/*/client', (socket) => {
		sockets.push(socket);
		socket.send(JSON.stringify({ kind: 'presence', isServerConnected: true }));
		socket.onMessage((raw) => {
			const message: { kind: string; capability: string; requestID: string; body?: Record<string, unknown> } = JSON.parse(String(raw));
			if (message.kind !== 'call') return;
			const answer = (body: object) => socket.send(JSON.stringify({ kind: 'result', requestID: message.requestID, status: 200, body }));
			if (message.capability === 'person.conversations.list') {
				listsAsked.push(message.body);
				return answer({ conversations });
			}
			if (message.capability === 'person.identity') return answer({ externalID: readerExternalID, name: '이샘플' });
			if (message.capability === 'person.people.list') return answer({ people: [], agentExternalID });
			if (message.capability === 'person.messages.list') return answer(answerMessages(message.body ?? {}));
			if (message.capability === 'person.inbox.list') return answer({ items: [] });
			answer({});
		});
	});
}

const channelRow = (page: Page, name: string) => page.locator('[data-sidebar="menu-item"]').filter({ hasText: name });

function tellEveryoneTheChannelChanged(sockets: WebSocketRoute[], conversationID: string): void {
	for (const socket of sockets) {
		socket.send(JSON.stringify({ kind: 'deliver', event: { kind: 'channel.changed', conversationID } }));
	}
}

test('a channel someone else archives leaves a member\'s sidebar without a reload, and comes back when it is restored', async ({ page }) => {
	const conversations = [notice, project];
	const sockets: WebSocketRoute[] = [];
	await signInToTheCompanyApp(page, conversations, sockets);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-project');
	await waitForHydration(page);
	await expect(channelRow(page, '프로젝트')).toBeVisible();
	await expect(page).toHaveURL(/channel=channel-project/);

	conversations.splice(conversations.indexOf(project), 1);
	tellEveryoneTheChannelChanged(sockets, project.id);

	await expect(channelRow(page, '프로젝트')).toHaveCount(0);
	await expect(page).toHaveURL(/channel=channel-notice/);

	conversations.push(project);
	tellEveryoneTheChannelChanged(sockets, project.id);

	await expect(channelRow(page, '프로젝트')).toBeVisible();
});

test('a channel change asks the company computer again for that channel alone', async ({ page }) => {
	const conversations = [notice, project];
	const sockets: WebSocketRoute[] = [];
	const listsAsked: unknown[] = [];
	await signInToTheCompanyApp(page, conversations, sockets, listsAsked);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await waitForHydration(page);
	await expect(channelRow(page, '프로젝트')).toBeVisible();

	conversations.splice(conversations.indexOf(project), 1, { ...project, name: '새 프로젝트' });
	tellEveryoneTheChannelChanged(sockets, project.id);

	await expect(channelRow(page, '새 프로젝트')).toBeVisible();
	expect(listsAsked.at(-1)).toEqual({ conversationIDs: [project.id] });
	const wholeLists = listsAsked.filter((body) => typeof body !== 'object' || body === null || !('conversationIDs' in body));
	expect(wholeLists).toHaveLength(1);
});

test('a reaction someone adds is read as a change since the conversation was read, not as the whole page again', async ({ page }) => {
	const sockets: WebSocketRoute[] = [];
	const messagesAsked: Record<string, unknown>[] = [];
	const greeting = { id: 'message-1', conversationID: notice.id, authorExternalID: readerExternalID, body: '안녕하세요', postedAt: '2026-10-06T02:00:00.000Z', reactions: [] as object[], attachments: [] };
	const answerMessages: MessagesAnswer = (body) => {
		messagesAsked.push(body);
		if (!body.since) return { messages: [greeting], hasMoreBefore: false, readAt: '2026-10-06T02:01:00.000Z' };
		return { messages: [{ ...greeting, reactions: [{ emoji: 'thumbsup', byExternalIDs: ['c'.repeat(64)] }] }], withdrawnIDs: [], hasMoreSince: false, readAt: '2026-10-06T02:02:00.000Z' };
	};
	await signInToTheCompanyApp(page, [notice], sockets, [], answerMessages);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await waitForHydration(page);
	await expect(page.getByText('안녕하세요')).toBeVisible();
	const pagesRead = messagesAsked.length;

	for (const socket of sockets) socket.send(JSON.stringify({ kind: 'deliver', event: { kind: 'message.changed', conversationID: notice.id } }));

	await expect.poll(() => messagesAsked.slice(pagesRead)).toEqual([{ conversationID: notice.id, since: '2026-10-06T02:01:00.000Z' }]);
	await expect(page.getByRole('button', { name: /👍/ })).toBeVisible();
});

test('a conversation reopened from this device shows the agent at work once, though the agent is also typing', async ({ page }) => {
	const sockets: WebSocketRoute[] = [];
	const messagesAsked: Record<string, unknown>[] = [];
	const agentExternalID = 'b'.repeat(64);
	const greeting = { id: 'message-1', conversationID: notice.id, authorExternalID: agentExternalID, body: '무엇을 도와드릴까요?', postedAt: '2026-10-06T02:00:00.000Z', reactions: [], attachments: [] };
	const answerMessages: MessagesAnswer = (body) => {
		messagesAsked.push(body);
		if (!body.since) return { messages: [greeting], hasMoreBefore: false, readAt: '2026-10-06T02:01:00.000Z' };
		return { messages: [], withdrawnIDs: [], hasMoreSince: false, readAt: '2026-10-06T02:02:00.000Z' };
	};
	await signInToTheCompanyApp(page, [notice], sockets, [], answerMessages, agentExternalID);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await expect(page.getByText('무엇을 도와드릴까요?')).toBeVisible();
	await expect.poll(() => messagesAsked.length).toBeGreaterThan(0);

	messagesAsked.length = 0;
	sockets.length = 0;
	await page.reload();
	await waitForHydration(page);
	await expect.poll(() => messagesAsked).toEqual([{ conversationID: notice.id, since: '2026-10-06T02:01:00.000Z' }]);
	const tellEveryone = (event: object) => {
		for (const socket of sockets) socket.send(JSON.stringify({ kind: 'deliver', event: { conversationID: notice.id, ...event } }));
	};
	tellEveryone({ kind: 'typing.started', authorExternalID: agentExternalID });
	tellEveryone({ kind: 'agent.working', work: { threadID: 'message-2', deliveryID: 'turn-1', steps: [{ title: 'web_search', status: 'in_progress' }] } });

	await expect(page.getByText('web_search')).toBeVisible();
	expect(await page.getByRole('status', { name: /김인턴/ }).count()).toBe(1);
});
