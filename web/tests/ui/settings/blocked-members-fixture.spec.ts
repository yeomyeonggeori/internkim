import { expect, test, type Page, type Route } from '@playwright/test';
import { answerThatTheMemberConsented } from '../support/member-consent';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';

test.use({ locale: 'ko-KR' });

type ToolCall = { tool: string; input: Record<string, unknown> };
type BlockedMember = { memberID: string; name: string; blockedAt: string };

const blockedMembers: BlockedMember[] = [
	{ memberID: '10000000-0000-4000-8000-000000000002', name: '박예시', blockedAt: '2026-12-17T01:00:00.000Z' },
	{ memberID: '10000000-0000-4000-8000-000000000003', name: '최견본', blockedAt: '2026-12-03T01:00:00.000Z' }
];

async function signInAsMember(page: Page): Promise<void> {
	await page.addInitScript(({ memberID, email }) => {
		const issuedAt = Math.floor(Date.now() / 1000);
		const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
		localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: memberID, iat: issuedAt, exp: issuedAt + 3600 })}.fixture`, refresh_token: 'nonfunctional-fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: issuedAt + 3600, user: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }));
	}, { memberID, email });
	await page.route('http://127.0.0.1:56801/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/auth/v1/user') return route.fulfill({ json: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
		if (url.pathname !== '/rest/v1/member') return route.fulfill({ json: [] });
		const member = { id: memberID, company_id: companyID, is_admin: false, name: '이샘플', company: { slug: 'example-co', locale: 'ko' } };
		const asksForOneRow = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
		await route.fulfill({ json: asksForOneRow ? member : [member] });
	});
	await page.route('**/api/member/me', (route) => route.fulfill({ json: { member: { memberID } } }));
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email, isAdmin: false } }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
}

type ListAnswer = { isRefused: boolean };

async function answerBlockTools(page: Page, calls: ToolCall[], listed: BlockedMember[], listAnswer: ListAnswer = { isRefused: false }): Promise<void> {
	await page.route('**/api/v1/tools/*/invoke', async (route: Route) => {
		const tool = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
		const { input }: { input: Record<string, unknown> } = route.request().postDataJSON();
		calls.push({ tool, input });
		if (tool === 'conversation_block_list' && listAnswer.isRefused) return route.fulfill({ status: 503, json: { error: 'refused by the fixture' } });
		if (tool === 'conversation_block_list') return route.fulfill({ json: { result: { blockedMembers: listed } } });
		if (tool === 'conversation_block_delete') return route.fulfill({ json: { result: { memberID: input.memberID } } });
		return route.fulfill({ status: 503, json: { error: `no fixture answers ${tool}` } });
	});
	await answerThatTheMemberConsented(page);
}

function blockedSection(page: Page) {
	return page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: '차단한 사람', exact: true }) });
}

test('blocked people are listed and unblocking one takes them off the list', async ({ page }) => {
	const calls: ToolCall[] = [];
	await signInAsMember(page);
	await answerBlockTools(page, calls, blockedMembers);
	await page.goto('/example-co/settings/messenger/');

	const section = blockedSection(page);
	await expect(section.getByRole('listitem').filter({ hasText: '박예시' })).toBeVisible({ timeout: 20000 });
	await expect(section.getByRole('listitem').filter({ hasText: '최견본' })).toBeVisible();

	await section.getByRole('button', { name: '박예시 님 차단 풀기', exact: true }).click();

	await expect
		.poll(() => calls.filter((call) => call.tool === 'conversation_block_delete').map((call) => call.input))
		.toEqual([{ memberID: blockedMembers[0].memberID }]);
	await expect(section.getByRole('listitem').filter({ hasText: '박예시' })).toHaveCount(0);
	await expect(page.getByText('박예시 님의 차단을 풀었습니다.')).toBeVisible();
	await expect(section.getByRole('listitem').filter({ hasText: '최견본' })).toBeVisible();
});

test('a member who blocked nobody sees the empty state', async ({ page }) => {
	await signInAsMember(page);
	await answerBlockTools(page, [], []);
	await page.goto('/example-co/settings/messenger/');

	await expect(blockedSection(page).getByText('차단한 사람이 없습니다.', { exact: true })).toBeVisible({ timeout: 20000 });
});

test('a list that does not load again keeps the people already shown and says it did not load', async ({ page }) => {
	const listAnswer: ListAnswer = { isRefused: false };
	await signInAsMember(page);
	await answerBlockTools(page, [], blockedMembers, listAnswer);
	await page.goto('/example-co/settings/messenger/');
	const section = blockedSection(page);
	await expect(section.getByRole('listitem').filter({ hasText: '박예시' })).toBeVisible({ timeout: 20000 });

	listAnswer.isRefused = true;
	const settingsMenu = page.getByRole('navigation', { name: '설정', exact: true });
	await settingsMenu.getByRole('link', { name: '알림', exact: true }).click();
	await settingsMenu.getByRole('link', { name: '메신저', exact: true }).click();

	await expect(page.locator('[data-slot="notice"]').filter({ hasText: '차단한 사람을 불러오지 못했습니다.' })).toBeVisible();
	await expect(section.getByRole('listitem').filter({ hasText: '박예시' })).toBeVisible();
	await expect(section.getByRole('listitem').filter({ hasText: '최견본' })).toBeVisible();
	await expect(section.getByText('차단한 사람이 없습니다.', { exact: true })).toHaveCount(0);
});
