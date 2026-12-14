import { expect, test, type Locator, type Page } from '@playwright/test';
import { waitForHydration } from '../support/hydration';
import { answerThatTheMemberConsented } from '../support/member-consent';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';
const readerExternalID = 'a'.repeat(64);
const ownerExternalID = 'b'.repeat(64);
const directory = [{ id: memberID, name: '이샘플', email, messenger: { buzz: readerExternalID }, is_admin: false }];

type Role = 'owner' | 'admin' | 'member';
type Conversation = {
	id: string;
	name: string;
	kind: 'group';
	isPrivate: boolean;
	participantExternalIDs: string[];
	roleOfExternalID: Record<string, Role>;
};
type ChangeAsked = { conversationID?: string; name?: string; visibility?: string };

function launchChannel(readerRole: Role): Conversation {
	return {
		id: 'channel-launch',
		name: '출시-준비',
		kind: 'group',
		isPrivate: false,
		participantExternalIDs: [readerExternalID, ownerExternalID],
		roleOfExternalID: { [readerExternalID]: readerRole, [ownerExternalID]: 'owner' }
	};
}

async function signInWith(page: Page, channel: Conversation, changes: ChangeAsked[], changeHeld: Promise<void> = Promise.resolve()): Promise<void> {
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
		socket.onMessage(async (raw) => {
			const message: { kind: string; capability: string; requestID: string; body?: ChangeAsked } = JSON.parse(String(raw));
			if (message.kind !== 'call') return;
			const answer = (body: object) => socket.send(JSON.stringify({ kind: 'result', requestID: message.requestID, status: 200, body }));
			if (message.capability === 'person.conversations.list') return answer({ conversations: [channel] });
			if (message.capability === 'person.identity') return answer({ externalID: readerExternalID, name: '이샘플' });
			if (message.capability === 'person.messages.list') return answer({ messages: [], hasMoreBefore: false });
			if (message.capability === 'person.inbox.list') return answer({ items: [] });
			if (message.capability === 'person.people.list') return answer({ people: [{ externalID: ownerExternalID, name: '박예시' }] });
			if (message.capability === 'person.channel.change') {
				const asked = message.body ?? {};
				changes.push({ conversationID: asked.conversationID, name: asked.name, visibility: asked.visibility });
				if (asked.name) channel.name = asked.name;
				if (asked.visibility) channel.isPrivate = asked.visibility === 'private';
				await changeHeld;
				return answer(asked.name ? { name: asked.name } : {});
			}
			answer({});
		});
	});
}

async function openDetails(page: Page, channel: Conversation): Promise<Locator> {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/messenger?channel=${channel.id}`);
	await waitForHydration(page);
	await page.getByRole('button', { name: '채널 정보' }).click();
	const details = page.getByRole('dialog', { name: '채널 정보' });
	await expect(details).toBeVisible();
	return details;
}

const channelRow = (page: Page, name: string) => page.locator('[data-sidebar="menu-item"]').filter({ hasText: name });

test('an owner renames the channel in place from the pencil beside its name', async ({ page }) => {
	const channel = launchChannel('owner');
	const changes: ChangeAsked[] = [];
	await signInWith(page, channel, changes);
	const details = await openDetails(page, channel);

	await details.getByRole('button', { name: '채널 이름 고치기' }).click();
	const field = details.getByRole('textbox', { name: '이름' });
	await expect(field).toHaveValue('출시-준비');
	await field.fill('');
	await field.press('Enter');
	await expect(details.getByRole('alert')).toHaveText('이름을 입력해 주세요.');
	expect(changes).toEqual([]);

	await field.fill('출시-점검');
	await field.press('Enter');

	await expect(details.getByText('출시-점검', { exact: true })).toBeVisible();
	await expect(channelRow(page, '출시-점검')).toBeVisible();
	expect(changes).toEqual([{ conversationID: channel.id, name: '출시-점검', visibility: undefined }]);
});

test('an admin makes the channel private and the change finishes behind the closed details', async ({ page }) => {
	const channel = launchChannel('admin');
	const changes: ChangeAsked[] = [];
	let releaseChange = () => {};
	const changeHeld = new Promise<void>((resolve) => (releaseChange = resolve));
	await signInWith(page, channel, changes, changeHeld);
	const details = await openDetails(page, channel);

	await details.getByRole('button', { name: '공개 범위 바꾸기: 공개' }).click();
	await page.getByRole('menuitemradio', { name: /비공개/ }).click();
	await expect(details).toBeHidden();

	await page.getByRole('button', { name: '채널 정보' }).click();
	await expect(details.getByRole('button', { name: '공개 범위 바꾸기: 변경 중' })).toBeDisabled();

	releaseChange();
	await expect(page.getByText('채널을 비공개로 바꿨습니다.')).toBeVisible();
	await expect(details.getByRole('button', { name: '공개 범위 바꾸기: 비공개' })).toBeEnabled();
	expect(changes).toEqual([{ conversationID: channel.id, name: undefined, visibility: 'private' }]);
});

test('an owner renames the channel from its menu in the channel list', async ({ page }) => {
	const channel = launchChannel('owner');
	const changes: ChangeAsked[] = [];
	await signInWith(page, channel, changes);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/messenger?channel=${channel.id}`);
	await waitForHydration(page);

	await channelRow(page, '출시-준비').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '이름 바꾸기' }).click();
	const dialog = page.getByRole('dialog', { name: '채널 이름 바꾸기' });
	await dialog.getByRole('textbox', { name: '이름' }).fill('출시-회고');
	await dialog.getByRole('button', { name: '저장' }).click();

	await expect(dialog).toBeHidden();
	await expect(channelRow(page, '출시-회고')).toBeVisible();
	expect(changes).toEqual([{ conversationID: channel.id, name: '출시-회고', visibility: undefined }]);
});

test('a plain member sees the name and visibility without any way to change them', async ({ page }) => {
	const channel = launchChannel('member');
	await signInWith(page, channel, []);
	const details = await openDetails(page, channel);

	await expect(details.getByText('출시-준비', { exact: true })).toBeVisible();
	await expect(details.getByRole('button', { name: '채널 이름 고치기' })).toHaveCount(0);
	await expect(details.getByRole('button', { name: /^공개 범위 바꾸기/ })).toHaveCount(0);
	await expect(details.getByText('공개', { exact: true })).toBeVisible();

	await details.getByRole('button', { name: '채널 정보 닫기' }).click();
	await channelRow(page, '출시-준비').click({ button: 'right' });
	await expect(page.getByRole('menuitem', { name: '채널 나가기' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: '이름 바꾸기' })).toHaveCount(0);
});
