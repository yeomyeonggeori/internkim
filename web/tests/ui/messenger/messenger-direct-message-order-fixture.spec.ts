import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { waitForHydration } from '../support/hydration';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';
const readerExternalID = 'a'.repeat(64);
const parkExternalID = 'b'.repeat(64);
const choiExternalID = 'c'.repeat(64);
const directory = [
	{ id: memberID, name: '이샘플', email, messenger: { buzz: readerExternalID }, is_admin: true },
	{ id: '10000000-0000-4000-8000-000000000002', name: '박예시', email: 'park@example.com', messenger: { buzz: parkExternalID }, is_admin: false },
	{ id: '10000000-0000-4000-8000-000000000003', name: '최견본', email: 'choi@example.com', messenger: { buzz: choiExternalID }, is_admin: false }
];

type Conversation = {
	id: string;
	name: string;
	kind: 'dm' | 'group';
	isPrivate: boolean;
	isWithTheAgent?: boolean;
	participantExternalIDs: string[];
	lastMessageAt?: string;
};

const agentExternalID = 'd'.repeat(64);

function companyConversations(): Conversation[] {
	return [
		{ id: 'channel-notice', name: '공지', kind: 'group', isPrivate: false, participantExternalIDs: [readerExternalID] },
		{ id: 'dm-choi', name: '최견본', kind: 'dm', isPrivate: true, participantExternalIDs: [readerExternalID, choiExternalID], lastMessageAt: '2026-11-15T09:00:00.000Z' },
		{ id: 'dm-agent', name: '김인턴', kind: 'dm', isPrivate: true, isWithTheAgent: true, participantExternalIDs: [readerExternalID, agentExternalID], lastMessageAt: '2026-11-01T09:00:00.000Z' },
		{ id: 'dm-park', name: '박예시', kind: 'dm', isPrivate: true, participantExternalIDs: [readerExternalID, parkExternalID], lastMessageAt: '2026-11-16T09:00:00.000Z' }
	];
}

async function signInToTheCompanyApp(page: Page, conversations: Conversation[], sockets: WebSocketRoute[], asked: string[] = [], pinned: string[] = []): Promise<void> {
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
		const reader = { id: memberID, company_id: companyID, is_admin: true, name: '이샘플', messenger: { buzz: readerExternalID }, company: { slug: 'example-co', locale: 'ko' } };
		const asksForOneRow = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
		await route.fulfill({ json: asksForOneRow ? reader : [reader] });
	});
	await page.route('**/api/member/me', (route) => route.fulfill({ json: { member: { memberID } } }));
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email, isAdmin: true } }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/agent/api/**', (route) => route.fulfill({ json: {} }));
	await page.route('**/api/v1/tools/*/invoke', async (route) => {
		const name = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
		const asked: unknown = route.request().postDataJSON();
		const input: unknown = typeof asked === 'object' && asked !== null ? Reflect.get(asked, 'input') : {};
		const channelID: unknown = typeof input === 'object' && input !== null ? Reflect.get(input, 'channelID') : '';
		if (name === 'channel_pin' && typeof channelID === 'string') pinned.push(channelID);
		if (name === 'channel_unpin') pinned.splice(0, pinned.length, ...pinned.filter((pinnedID) => pinnedID !== channelID));
		if (name.startsWith('channel_')) return route.fulfill({ json: { tool: name, result: { pinnedChannels: [...pinned], channelOrder: [] } } });
		if (name === 'notification_settings_get') return route.fulfill({ json: { tool: name, result: { categories: [], mutedConversationIDs: [] } } });
		await route.fulfill({ json: { tool: name, result: {} } });
	});
	await page.routeWebSocket('**/company/*/client', (socket) => {
		sockets.push(socket);
		socket.send(JSON.stringify({ kind: 'presence', isServerConnected: true }));
		socket.onMessage((raw) => {
			const message: { kind: string; capability: string; requestID: string } = JSON.parse(String(raw));
			if (message.kind !== 'call') return;
			asked.push(message.capability);
			const answer = (body: object) => socket.send(JSON.stringify({ kind: 'result', requestID: message.requestID, status: 200, body }));
			if (message.capability === 'person.conversations.list') return answer({ conversations });
			if (message.capability === 'person.identity') return answer({ externalID: readerExternalID, name: '이샘플' });
			if (message.capability === 'person.messages.list') return answer({ messages: [], hasMoreBefore: false });
			if (message.capability === 'person.inbox.list') return answer({ items: [] });
			if (message.capability === 'person.people.list') return answer({ people: [] });
			answer({});
		});
	});
}

const directMessageNames = (page: Page) =>
	page.locator('[data-reorder-key]').filter({ has: page.locator('[data-sidebar="menu-button"]') }).allInnerTexts();

test('direct conversations run newest message first under the conversation with the agent, and one that hears a message rises', async ({ page }) => {
	const conversations = companyConversations();
	const sockets: WebSocketRoute[] = [];
	await signInToTheCompanyApp(page, conversations, sockets);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await waitForHydration(page);
	await expect.poll(() => directMessageNames(page)).toEqual(['김인턴', '박예시', '최견본']);

	const choi = conversations.find((conversation) => conversation.id === 'dm-choi');
	if (choi) choi.lastMessageAt = '2026-11-16T10:00:00.000Z';
	for (const socket of sockets) {
		socket.send(JSON.stringify({ kind: 'deliver', event: { kind: 'message.arrived', conversationID: 'dm-choi', messageID: 'arrived-choi', authorExternalID: choiExternalID } }));
	}

	await expect.poll(() => directMessageNames(page)).toEqual(['김인턴', '최견본', '박예시']);
});

test('a direct conversation pinned from its menu stays under the agent in pin order, past a newer message, until it is unpinned', async ({ page }) => {
	const conversations = companyConversations();
	const sockets: WebSocketRoute[] = [];
	const pinned: string[] = [];
	await signInToTheCompanyApp(page, conversations, sockets, [], pinned);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await waitForHydration(page);
	await expect.poll(() => directMessageNames(page)).toEqual(['김인턴', '박예시', '최견본']);
	const row = (id: string) => page.locator(`[data-reorder-key="${id}"]`);
	const pinnedMark = (id: string) => row(id).getByRole('img', { name: '고정됨' });

	await row('dm-agent').click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '이 대화 알림 끄기' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: '고정하기' })).toHaveCount(0);
	await page.keyboard.press('Escape');

	await row('dm-choi').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '고정하기' }).click();
	await expect.poll(() => directMessageNames(page)).toEqual(['김인턴', '최견본', '박예시']);
	await expect(pinnedMark('dm-choi')).toBeVisible();
	await expect(pinnedMark('dm-park')).toHaveCount(0);

	await row('dm-park').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '고정하기' }).click();
	await expect(page.getByRole('menu')).toHaveCount(0);
	await page.mouse.move(800, 400);
	await expect.poll(() => directMessageNames(page)).toEqual(['김인턴', '최견본', '박예시']);

	conversations.push({ id: 'dm-newcomer', name: '새 대화', kind: 'dm', isPrivate: true, participantExternalIDs: [readerExternalID, 'e'.repeat(64)], lastMessageAt: '2026-11-17T09:00:00.000Z' });
	for (const socket of sockets) {
		socket.send(JSON.stringify({ kind: 'deliver', event: { kind: 'message.arrived', conversationID: 'dm-newcomer', messageID: 'arrived-newcomer', authorExternalID: 'e'.repeat(64) } }));
	}
	await expect.poll(() => directMessageNames(page)).toEqual(['김인턴', '최견본', '박예시', '새 대화']);

	await row('dm-choi').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '고정 해제' }).click();
	await page.mouse.move(800, 400);
	await expect.poll(() => directMessageNames(page)).toEqual(['김인턴', '박예시', '새 대화', '최견본']);
	await expect(pinnedMark('dm-choi')).toHaveCount(0);

	await page.reload();
	await waitForHydration(page);
	await expect.poll(() => directMessageNames(page)).toEqual(['김인턴', '박예시', '새 대화', '최견본']);
	await expect(pinnedMark('dm-park')).toBeVisible();
});

function arrivedFromPark(id: string, body: string, attachments: object[]) {
	return { id, conversationID: 'dm-park', authorExternalID: parkExternalID, body, postedAt: new Date().toISOString(), mentions: { externalIDs: [], isEveryone: false }, reactions: [], attachments };
}

async function openTheConversationWithPark(page: Page, sockets: WebSocketRoute[], asked: string[]): Promise<void> {
	await signInToTheCompanyApp(page, companyConversations(), sockets, asked);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=dm-park');
	await waitForHydration(page);
	const listReads = () => asked.filter((capability) => capability === 'person.messages.list').length;
	await expect.poll(listReads).toBeGreaterThan(0);
}

function deliverArrival(sockets: WebSocketRoute[], message: ReturnType<typeof arrivedFromPark>): void {
	for (const socket of sockets) {
		socket.send(JSON.stringify({ kind: 'deliver', event: { kind: 'message.arrived', conversationID: 'dm-park', messageID: message.id, authorExternalID: parkExternalID, message } }));
	}
}

test('a message that arrives carrying itself shows in the open conversation', async ({ page }) => {
	const sockets: WebSocketRoute[] = [];
	const asked: string[] = [];
	await openTheConversationWithPark(page, sockets, asked);

	deliverArrival(sockets, arrivedFromPark('arrived-words', '오후 회의 자료 확인 부탁드려요', []));

	await expect(page.getByText('오후 회의 자료 확인 부탁드려요')).toBeVisible();
});
