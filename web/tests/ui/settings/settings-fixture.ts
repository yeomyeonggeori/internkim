import type { Page, Route } from '@playwright/test';
import { answerThatTheMemberConsented } from '../support/member-consent';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';

export type ToolCall = { tool: string; input: Record<string, unknown> };
export type ToolAnswers = Record<string, (input: Record<string, unknown>) => unknown>;

export async function signInToExampleCompany(page: Page, isAdmin: boolean): Promise<void> {
	await page.addInitScript(({ memberID, email }) => {
		const issuedAt = Math.floor(Date.now() / 1000);
		const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
		localStorage.setItem('sb-127-auth-token', JSON.stringify({ access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: memberID, iat: issuedAt, exp: issuedAt + 3600 })}.fixture`, refresh_token: 'nonfunctional-fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: issuedAt + 3600, user: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }));
	}, { memberID, email });
	await page.route('http://127.0.0.1:56801/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/auth/v1/user') return route.fulfill({ json: { id: memberID, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
		if (url.pathname !== '/rest/v1/member') return route.fulfill({ json: [] });
		const member = { id: memberID, company_id: companyID, is_admin: isAdmin, name: '이샘플', company: { slug: 'example-co', locale: 'ko' } };
		const asksForOneRow = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
		await route.fulfill({ json: asksForOneRow ? member : [member] });
	});
	await page.route('**/api/member/me', (route) => route.fulfill({ json: { member: { memberID } } }));
	await page.route('**/auth/session**', (route) => route.fulfill({ json: { authenticated: true, email, isAdmin } }));
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
}

export async function answerTools(page: Page, calls: ToolCall[], answers: ToolAnswers): Promise<void> {
	await page.route('**/api/v1/tools/*/invoke', async (route: Route) => {
		const tool = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
		const { input }: { input: Record<string, unknown> } = route.request().postDataJSON();
		calls.push({ tool, input });
		const answer = answers[tool];
		if (!answer) return route.fulfill({ status: 503, json: { error: `no fixture answers ${tool}` } });
		return route.fulfill({ json: { result: answer(input) } });
	});
	await answerThatTheMemberConsented(page);
}

export async function recordCompanyComputerCalls(page: Page, capabilities: string[]): Promise<void> {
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
