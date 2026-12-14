import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { waitForHydration } from '../support/hydration';
import { answerThatTheMemberConsented } from '../support/member-consent';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';
const readerExternalID = 'a'.repeat(64);
const parkExternalID = 'b'.repeat(64);
const channelID = 'channel-notice';
const written = '회의실 예약 부탁해요';
const directory = [
	{ id: memberID, name: '이샘플', email, messenger: { buzz: readerExternalID }, is_admin: true },
	{ id: '10000000-0000-4000-8000-000000000002', name: '박예시', email: 'park@example.com', messenger: { buzz: parkExternalID }, is_admin: false }
];
const conversations = [
	{ id: channelID, name: '공지', kind: 'group', isPrivate: false, participantExternalIDs: [readerExternalID, parkExternalID] }
];

const offline = { status: 503, body: { error: 'server_offline' } };

type Call = { kind: string; capability: string; requestID: string; body?: Record<string, unknown> };

class CompanyComputerFixture {
	isServing = true;
	losesPowerOnNextSend = false;
	readonly sent: Record<string, unknown>[] = [];
	private readonly clients = new Set<WebSocketRoute>();

	connect(socket: WebSocketRoute): void {
		this.clients.add(socket);
		socket.onClose(() => this.clients.delete(socket));
		socket.send(this.presence());
		socket.onMessage((raw) => {
			const call: Call = JSON.parse(String(raw));
			if (call.kind !== 'call') return;
			if (call.capability === 'person.message.send' && this.losesPowerOnNextSend) {
				this.losesPowerOnNextSend = false;
				void socket.close();
				return;
			}
			socket.send(JSON.stringify({ kind: 'result', requestID: call.requestID, ...this.answer(call.capability, call.body ?? {}) }));
			if (call.capability === 'person.media.upload' && this.isServing) this.finishTaking(socket, call.body ?? {});
		});
	}

	private finishTaking(socket: WebSocketRoute, body: Record<string, unknown>): void {
		const attachment = { address: 'https://media.example.com/notes.txt', digest: 'd1', sizeBytes: 5, filename: body.filename, contentType: body.contentType };
		socket.send(JSON.stringify({ kind: 'deliver', event: { kind: 'transfer.done', transferID: body.transferID, result: { attachment } } }));
	}

	comeBack(): void {
		this.isServing = true;
		for (const socket of this.clients) socket.send(this.presence());
	}

	private presence(): string {
		return JSON.stringify({ kind: 'presence', isServerConnected: this.isServing, serverSeenAt: 1 });
	}

	private sentMessages(): Record<string, unknown>[] {
		return this.sent.map((body, index) => ({
			id: `sent-${index + 1}`,
			conversationID: channelID,
			authorExternalID: readerExternalID,
			body: body.body,
			postedAt: '2026-12-03T01:00:00.000Z',
			reactions: [],
			attachments: []
		}));
	}

	private answer(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.message.send') return this.send(body);
		if (capability === 'person.media.upload') return this.isServing ? { status: 202, body: { transfer: { state: 'pending' } } } : offline;
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations } };
		if (capability === 'person.identity') return { status: 200, body: { externalID: readerExternalID, name: '이샘플' } };
		if (capability === 'person.messages.list') return { status: 200, body: { messages: this.sentMessages(), hasMoreBefore: false } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: [] } };
		if (capability === 'person.people.list') return { status: 200, body: { people: [{ externalID: parkExternalID, name: '박예시' }] } };
		return { status: 200, body: {} };
	}

	private send(body: Record<string, unknown>): { status: number; body: unknown } {
		if (!this.isServing) return offline;
		this.sent.push(body);
		return { status: 200, body: this.sentMessages().at(-1) };
	}
}

async function signInToTheCompanyApp(page: Page, companyComputer: CompanyComputerFixture): Promise<void> {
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
	await answerThatTheMemberConsented(page);
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email, isAdmin: true } }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/agent/api/**', (route) => route.fulfill({ json: {} }));
	await page.routeWebSocket('**/company/*/client', (socket) => companyComputer.connect(socket));
}

const storeHeaders = {
	'access-control-allow-origin': '*',
	'access-control-allow-headers': '*',
	'access-control-allow-methods': 'POST, PATCH, HEAD, OPTIONS',
	'access-control-expose-headers': 'location, upload-offset'
};

function theStoreTaking(method: string): { status: number; headers: Record<string, string> } {
	if (method === 'OPTIONS') return { status: 204, headers: storeHeaders };
	if (method === 'POST') return { status: 201, headers: { ...storeHeaders, location: 'http://127.0.0.1:56801/storage/v1/upload/resumable/upload-1' } };
	return { status: 204, headers: { ...storeHeaders, 'upload-offset': '5' } };
}

const heldNotice = (page: Page) => page.getByRole('group', { name: '회사 컴퓨터가 돌아오면 보내겠습니다' });
const unansweredText = '회사 컴퓨터가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.';
const failureActions = (page: Page) => page.getByRole('group', { name: new RegExp(`^(보내지 못했습니다|${unansweredText.replaceAll('.', '\\.')})$`) });
const unansweredActions = (page: Page) => page.getByRole('group', { name: unansweredText });

test('a message sent while no company computer serves is held through a reload and sent once it is back', async ({ page }) => {
	const companyComputer = new CompanyComputerFixture();
	await signInToTheCompanyApp(page, companyComputer);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/messenger?channel=${channelID}`);
	await waitForHydration(page);

	companyComputer.isServing = false;
	await page.getByRole('combobox', { name: '메시지를 입력하세요' }).fill(written);
	await page.getByRole('button', { name: '보내기' }).click();

	await expect(page.getByText(written)).toBeVisible();
	await expect(heldNotice(page)).toBeVisible();
	await expect(failureActions(page)).toHaveCount(0);
	await expect(page.getByRole('button', { name: '다시 전송' })).toHaveCount(0);

	await page.reload();
	await waitForHydration(page);

	await expect(page.getByText(written)).toBeVisible();
	await expect(heldNotice(page)).toBeVisible();
	await expect(failureActions(page)).toHaveCount(0);
	expect(companyComputer.sent).toHaveLength(0);

	companyComputer.comeBack();

	await expect(page.locator('[data-message-id="sent-1"]').filter({ hasText: written })).toBeVisible();
	await expect(heldNotice(page)).toHaveCount(0);
	await expect(failureActions(page)).toHaveCount(0);
	await expect(page.getByText(written)).toHaveCount(1);
	expect(companyComputer.sent).toEqual([expect.objectContaining({ conversationID: channelID, body: written })]);
});

test('a file sent while no company computer serves is held with the message and sent with it once it is back', async ({ page }) => {
	const companyComputer = new CompanyComputerFixture();
	await signInToTheCompanyApp(page, companyComputer);
	await page.route('http://127.0.0.1:56801/storage/v1/upload/resumable**', (route) => route.fulfill(theStoreTaking(route.request().method())));
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/messenger?channel=${channelID}`);
	await waitForHydration(page);

	companyComputer.isServing = false;
	await page.locator('input[type="file"]').first().setInputFiles([{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') }]);
	await page.getByRole('combobox', { name: '메시지를 입력하세요' }).fill(written);
	await page.getByRole('button', { name: '보내기' }).click();

	await expect(heldNotice(page)).toBeVisible();
	await expect(page.getByText('notes.txt')).toBeVisible();
	await expect(failureActions(page)).toHaveCount(0);

	companyComputer.comeBack();

	await expect(page.locator('[data-message-id="sent-1"]').filter({ hasText: written })).toBeVisible();
	await expect(heldNotice(page)).toHaveCount(0);
	expect(companyComputer.sent).toEqual([
		expect.objectContaining({
			body: written,
			attachments: [expect.objectContaining({ filename: 'notes.txt', address: 'https://media.example.com/notes.txt' })],
			sendID: expect.any(String),
			sentAt: expect.any(String)
		})
	]);
});

test('a message the company computer never answers says so, is not held, and is sent on retry', async ({ page }) => {
	const companyComputer = new CompanyComputerFixture();
	await signInToTheCompanyApp(page, companyComputer);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/messenger?channel=${channelID}`);
	await waitForHydration(page);

	companyComputer.losesPowerOnNextSend = true;
	await page.getByRole('combobox', { name: '메시지를 입력하세요' }).fill(written);
	await page.getByRole('button', { name: '보내기' }).click();

	await expect(unansweredActions(page)).toBeVisible();
	await expect(heldNotice(page)).toHaveCount(0);
	expect(companyComputer.sent).toHaveLength(0);

	await unansweredActions(page).getByRole('button', { name: '다시 전송' }).click();

	await expect(page.locator('[data-message-id="sent-1"]').filter({ hasText: written })).toBeVisible();
	await expect(unansweredActions(page)).toHaveCount(0);
	await expect(page.getByText(written)).toHaveCount(1);
	expect(companyComputer.sent).toEqual([expect.objectContaining({ conversationID: channelID, body: written })]);
});

test('a message that failed to send stays failed through a reload until it is deleted', async ({ page }) => {
	const companyComputer = new CompanyComputerFixture();
	await signInToTheCompanyApp(page, companyComputer);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/messenger?channel=${channelID}`);
	await waitForHydration(page);

	companyComputer.losesPowerOnNextSend = true;
	await page.getByRole('combobox', { name: '메시지를 입력하세요' }).fill(written);
	await page.getByRole('button', { name: '보내기' }).click();
	await expect(unansweredActions(page)).toBeVisible();

	await page.reload();
	await waitForHydration(page);

	await expect(page.getByText(written)).toBeVisible();
	await expect(failureActions(page).getByRole('button', { name: '다시 전송' })).toBeVisible();
	await failureActions(page).getByRole('button', { name: '삭제' }).click();
	await expect(page.getByText(written)).toHaveCount(0);

	await page.reload();
	await waitForHydration(page);

	await expect(page.getByRole('combobox', { name: '메시지를 입력하세요' })).toBeVisible();
	await expect(page.getByText(written)).toHaveCount(0);
	await expect(failureActions(page)).toHaveCount(0);
	expect(companyComputer.sent).toHaveLength(0);
});
