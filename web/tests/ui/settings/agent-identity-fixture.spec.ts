import { expect, test, type Page, type Route } from '@playwright/test';
import { answerThatTheMemberConsented } from '../support/member-consent';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';
const identity = { schemaVersion: 1, names: ['김인턴', 'Intern Kim', '인턴킴'], handle: 'internkim', role: '업무 보조', introduction: '검증 가능한 도움을 제공합니다.' };

type ToolCall = { tool: string; input: Record<string, unknown> };

async function signInAsAdministrator(page: Page): Promise<void> {
	await page.addInitScript(({ memberID, email }) => {
		const issuedAt = Math.floor(Date.now() / 1000);
		const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
		localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: memberID, iat: issuedAt, exp: issuedAt + 3600 })}.fixture`, refresh_token: 'nonfunctional-fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: issuedAt + 3600, user: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }));
	}, { memberID, email });
	await page.route('http://127.0.0.1:56801/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/auth/v1/user') return route.fulfill({ json: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
		if (url.pathname !== '/rest/v1/member') return route.fulfill({ json: [] });
		const administrator = { id: memberID, company_id: companyID, is_admin: true, name: '이샘플', company: { slug: 'example-co', locale: 'ko' } };
		const asksForOneRow = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
		await route.fulfill({ json: asksForOneRow ? administrator : [administrator] });
	});
	await page.route('**/api/member/me', (route) => route.fulfill({ json: { member: { memberID } } }));
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email, isAdmin: true } }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
}

async function answerIdentityTools(page: Page, calls: ToolCall[]): Promise<void> {
	await page.route('**/api/v1/tools/*/invoke', async (route: Route) => {
		const tool = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
		const { input }: { input: Record<string, unknown> } = route.request().postDataJSON();
		calls.push({ tool, input });
		if (tool === 'persona_identity_get') return route.fulfill({ json: { result: identity } });
		if (tool === 'persona_identity_update') return route.fulfill({ json: { result: { ...identity, ...input } } });
		return route.fulfill({ status: 503, json: { error: `no fixture answers ${tool}` } });
	});
	await answerThatTheMemberConsented(page);
}

async function recordCompanyComputerCalls(page: Page, capabilities: string[]): Promise<void> {
	await page.routeWebSocket('**/company/*/client', (socket) => {
		socket.send(JSON.stringify({ kind: 'presence', isServerConnected: true }));
		socket.onMessage((raw) => {
			const message: { kind: string; capability: string; requestID: string } = JSON.parse(String(raw));
			if (message.kind !== 'call') return;
			capabilities.push(message.capability);
			socket.send(JSON.stringify({ kind: 'result', requestID: message.requestID, status: 404, body: { error: 'no fixture' } }));
		});
	});
}

function identityCard(page: Page) {
	return page.locator('[data-slot="card"]').filter({ has: page.locator('[data-slot="card-title"]').filter({ hasText: /^이름과 소개$/ }) });
}

test('an administrator saves a nickname through the identity tools', async ({ page }) => {
	const calls: ToolCall[] = [];
	const capabilities: string[] = [];
	await signInAsAdministrator(page);
	await answerIdentityTools(page, calls);
	await recordCompanyComputerCalls(page, capabilities);

	await page.goto('/example-co/settings/agent/');
	const card = identityCard(page);
	await expect(card.getByText('김인턴', { exact: true })).toBeVisible();
	await card.getByRole('button', { name: '별명 추가' }).click();
	await card.getByRole('textbox', { name: '별명 추가' }).fill('샘플봇');
	await card.getByRole('textbox', { name: '별명 추가' }).press('Enter');
	await card.getByRole('button', { name: '저장' }).click();

	await expect.poll(() => calls.find((call) => call.tool === 'persona_identity_update')?.input).toEqual({
		names: ['김인턴', 'Intern Kim', '인턴킴', '샘플봇'],
		handle: 'internkim',
		role: '업무 보조',
		introduction: '검증 가능한 도움을 제공합니다.'
	});
	await expect(card.getByRole('button', { name: '저장' })).toBeDisabled();
	expect(capabilities.filter((capability) => capability.startsWith('person.persona.identity'))).toEqual([]);
});
