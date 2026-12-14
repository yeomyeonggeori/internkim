import { expect, test, type Page } from '@playwright/test';
import { waitForHydration } from '../support/hydration';
import { answerThatTheMemberConsented } from '../support/member-consent';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';
const readerExternalID = 'a'.repeat(64);
const directory = [{ id: memberID, name: '이샘플', email, messenger: { buzz: readerExternalID }, is_admin: false }];

type Conversation = { id: string; name: string; kind: 'group'; isPrivate: boolean; participantExternalIDs: string[] };
type LeaveAnswer = { status: number; body: object };

const notice: Conversation = { id: 'channel-notice', name: '공지', kind: 'group', isPrivate: false, participantExternalIDs: [readerExternalID] };
const project: Conversation = { id: 'channel-project', name: '프로젝트', kind: 'group', isPrivate: false, participantExternalIDs: [readerExternalID] };

class HeldLeave {
	private release: ((answer: LeaveAnswer) => void) | null = null;
	readonly answer = new Promise<LeaveAnswer>((resolve) => {
		this.release = resolve;
	});

	finish(answer: LeaveAnswer): void {
		this.release?.(answer);
	}
}

async function signInToTheCompanyApp(page: Page, conversations: Conversation[], leave: HeldLeave): Promise<void> {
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
	await answerThatTheMemberConsented(page);
	await page.routeWebSocket('**/company/*/client', (socket) => {
		socket.send(JSON.stringify({ kind: 'presence', isServerConnected: true }));
		socket.onMessage((raw) => {
			const message: { kind: string; capability: string; requestID: string } = JSON.parse(String(raw));
			if (message.kind !== 'call') return;
			const answer = (body: object, status = 200) => socket.send(JSON.stringify({ kind: 'result', requestID: message.requestID, status, body }));
			if (message.capability === 'person.channel.leave') {
				void leave.answer.then(({ status, body }) => answer(body, status));
				return;
			}
			if (message.capability === 'person.conversations.list') return answer({ conversations });
			if (message.capability === 'person.identity') return answer({ externalID: readerExternalID, name: '이샘플' });
			if (message.capability === 'person.people.list') return answer({ people: [], agentExternalID: '' });
			if (message.capability === 'person.messages.list') return answer({ messages: [], hasMoreBefore: false });
			if (message.capability === 'person.inbox.list') return answer({ items: [] });
			answer({});
		});
	});
}

const channelRow = (page: Page, name: string) => page.locator('[data-sidebar="menu-item"]').filter({ hasText: name });

async function confirmLeaving(page: Page, name: string): Promise<void> {
	await channelRow(page, name).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '채널 나가기' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: '채널 나가기' }).click();
}

async function openMessenger(page: Page, conversations: Conversation[], leave: HeldLeave): Promise<void> {
	await signInToTheCompanyApp(page, conversations, leave);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await waitForHydration(page);
	await expect(channelRow(page, '프로젝트')).toBeVisible();
}

test('leaving a channel closes the question at once and finishes behind it', async ({ page }) => {
	const conversations = [notice, project];
	const leave = new HeldLeave();
	await openMessenger(page, conversations, leave);

	await confirmLeaving(page, '프로젝트');

	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await expect(channelRow(page, '프로젝트')).toHaveCount(0);
	await expect(page.getByText('채널을 나가는 중입니다.')).toBeVisible();

	conversations.splice(conversations.indexOf(project), 1);
	leave.finish({ status: 200, body: {} });

	await expect(page.getByText('채널을 나갔습니다.')).toBeVisible();
	await expect(channelRow(page, '프로젝트')).toHaveCount(0);
});

test('a channel the company computer would not let go of comes back with a failure notice', async ({ page }) => {
	const leave = new HeldLeave();
	await openMessenger(page, [notice, project], leave);

	await confirmLeaving(page, '프로젝트');

	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await expect(channelRow(page, '프로젝트')).toHaveCount(0);

	leave.finish({ status: 500, body: { error: 'the channel could not be left' } });

	await expect(page.getByText('채널 나가기를 실패했습니다.')).toBeVisible();
	await expect(channelRow(page, '프로젝트')).toBeVisible();
});
