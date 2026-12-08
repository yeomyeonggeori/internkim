import { expect, test, type Page, type Route } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from './workspace-loading-fixture';
import { createDevTasksMockResponse } from '../../../dev-tasks-mock-plugin';

const companyID = '20000000-0000-4000-8000-000000000001';
const categories = ['A', 'B', 'C'].map((code, index) => ({ code, slug: `folder-${index}`, name: ['Company overview', 'Products', 'Operations'][index], nameKO: ['회사 소개', '제품', '운영'][index], parent: null, description: '' }));
const documents = Array.from({ length: 3 }, (_, index) => ({ documentID: `document-${index}`, documentNumber: null, kind: 'document', documentType: 'memo', title: `Fixture 자료 ${index + 1}`, counterpart: null, language: 'ko', filePath: null, summary: '검토를 위해 공유한 예시 자료입니다.', requesterID: null, createdAt: '2026-10-06T03:00:00Z', updatedAt: '2026-10-06T03:00:00Z', categoryCode: 'A', date: '2026-10-06', period: null, status: 'published', supersedes: null, sha256: null, tags: [], storagePath: null, sizeBytes: null, published: null }));

test.use({ locale: 'ko-KR' });

class SupplementaryFixture extends WorkspaceLoadingFixture {
	readonly statuses = new Map<string, number>();
	isAdmin = true;
	tool(name: string, input: Record<string, unknown>): unknown {
		if (name === 'host_version_get') return { installedVersion: 'v2026.10.06.000001', channel: 'stable', updateMethod: 'apt', isUpdateAvailable: false };
		if (name === 'dataroom_get') return { categories, shares: [], canManage: false };
		if (name === 'company_document_list') return { count: documents.length, documents };
		return super.tool(name, input);
	}
	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		const status = this.statuses.get(capability);
		if (status) return { status, body: { error: 'Fixture read refused' } };
		if (capability === 'person.files.download') return { status: 200, body: { transfer: { state: 'ready', address: 'http://127.0.0.1:56801/storage/v1/object/asset/loading/sample.md', sizeBytes: 64 } } };
		if (capability === 'person.persona.user') return { status: 200, body: { schemaVersion: 1, callMe: '샘플 님' } };
		const paths: Record<string, string> = { 'person.runs.inbound': '/runs/api/inbound', 'person.runs.llm_call': '/runs/api/llm-call', 'person.runs.turn_input': '/runs/api/turn-input' };
		if (paths[capability]) return createDevTasksMockResponse(this.runs, { method: 'GET', pathname: paths[capability], searchParams: new URLSearchParams(Object.entries(body).map(([key, value]) => [key, String(value)])), body: '' }) ?? { status: 404, body: {} };
		return super.host(capability, body);
	}
}

async function prepare(page: Page, fixture: SupplementaryFixture) {
	await prepareWorkspaceLoading(page, fixture);
	async function reply(route: Route, name: string, json: unknown) {
		await fixture.waitFor(name);
		const status = fixture.statuses.get(name) ?? 200;
		await route.fulfill({ status, json: status >= 400 ? { error: 'Fixture read refused', message: 'Fixture read refused' } : json });
	}
	await page.route('**/api/v1/tokens', route => reply(route, 'tokens', { tokens: [{ name: 'fixture-review-token', permission: 'read', expiresAt: '2027-01-01T00:00:00Z', lastUsedAt: null }] }));
	await page.route('**/api/company/host-setup', route => reply(route, 'host-setup', { company: { id: companyID, name: '예시 회사', slug: 'example-co' }, hasConfiguration: true, lastSeenAt: '2026-10-06T03:00:00Z' }));
	await page.route('**/api/company/box', route => route.fulfill({ json: { connected: null, empty: [] } }));
	await page.route('**/api/member/push-device', route => route.fulfill({ json: { serverKey: '', isServerKeyVaulted: false, hasClaimedDevice: false } }));
	await page.route('**/admin/api/diagnostics/service-logs?*', route => reply(route, 'service-logs', { service: 'blueclaw', lines: ['2026-10-06T03:00:00Z task accepted', '2026-10-06T03:00:01Z model request started', '2026-10-06T03:00:04Z task completed'], count: 3 }));
	await page.route(`**/api/v1/data-room/${companyID}`, route => reply(route, 'public-data-room', { categories: categories.map(({ nameKO, ...category }) => ({ ...category, name_ko: nameKO })), documents: documents.map(document => ({ id: document.documentID, title: document.title, summary: document.summary, category_code: document.categoryCode, document_date: document.date, status: document.status, extension: null })), company: { profile: {}, metrics: [], records: [] }, viewer: null }));
	await page.route('http://127.0.0.1:56801/**', async route => {
		const path = new URL(route.request().url()).pathname;
		if (path === '/rest/v1/member' && !fixture.isAdmin) return route.fulfill({ json: { id: '10000000-0000-4000-8000-000000000001', company_id: companyID, is_admin: false, name: '이샘플', company: { slug: 'example-co', locale: 'ko' } } });
		if (path === '/auth/v1/passkeys') return reply(route, 'passkeys', [{ id: 'fixture-passkey', friendly_name: 'Sample computer', created_at: '2026-01-01T00:00:00Z', last_used_at: null }]);
		if (path === '/auth/v1/user/oauth/grants') return reply(route, 'grants', []);
		if (path === '/auth/v1/oauth/authorizations/fixture-authorization') return reply(route, 'oauth', { authorization_id: 'fixture-authorization', client: { id: 'fixture-client', name: 'Sample reporting app', uri: 'http://localhost:8080', logo_uri: null }, user: { id: 'sample', email: 'member@example.com' }, redirect_uri: 'http://localhost:8080/callback', scope: 'openid', expires_at: '2026-10-06T04:00:00Z' });
		if (path === '/storage/v1/object/sign/asset/loading/sample.md') {
			if (route.request().method() === 'POST') return route.fulfill({ json: { signedURL: '/object/sign/asset/loading/sample.md?token=fixture' } });
			return route.fulfill({ contentType: 'text/plain', body: '# Fixture preview\n\n검토용 예시 문서입니다.\n\n- 준비한 사항\n- 다음에 확인할 사항' });
		}
		return route.fallback();
	});
}

for (const target of ['memory', 'files', 'mail', 'runs']) {
	const status = 403;
	test(`${target} removes retained records after current ${status} read denial`, async ({ page }) => {
		const fixture = new SupplementaryFixture();
		await prepare(page, fixture);
		await page.goto(`/example-co/${target}`);
		if (target === 'memory') {
			const fact = page.locator('main button[aria-pressed]').filter({ has: page.locator('p') }).first();
			await expect(fact).toBeVisible();
			await fact.click();
			fixture.statuses.set('person.memory.facts', status);
			await page.getByRole('main').getByRole('button', { name: '새로고침', exact: true }).click();
			await expect(page.getByRole('alert')).toBeVisible();
			await expect(fact).toHaveCount(0);
			await expect(page.locator('#memory-layers-title')).toHaveCount(0);
		} else if (target === 'files') {
			const entry = page.getByRole('button', { name: /주간-회고-1.md/ });
			await expect(entry).toBeVisible();
			await entry.click();
			await expect(page.locator('article:has-text("Fixture preview")')).toBeVisible();
			fixture.statuses.set('person.files.list', status);
			await page.getByRole('region', { name: '파일', exact: true }).getByRole('button', { name: '새로고침', exact: true }).click();
			await expect(page.getByRole('alert')).toBeVisible();
			await expect(entry).toHaveCount(0);
			await expect(page.locator('article:has-text("Fixture preview")')).toHaveCount(0);
		} else if (target === 'mail') {
			const message = page.getByRole('button', { name: /메일 캐시 동작 확인/ }).first();
			await expect(message).toBeVisible();
			await page.route('**/api/v1/tools/mail_message_list/invoke', route => route.fulfill({ status, json: { error: 'Fixture access denied' } }));
			await page.getByRole('button', { name: '새로고침', exact: true }).click();
			await expect(page.getByRole('alert')).toBeVisible();
			await expect(message).toHaveCount(0);
		} else {
			await expect(page.locator('main tbody').first()).toBeVisible();
			fixture.statuses.set('person.runs.list', status);
			await page.getByRole('button', { name: '새로고침', exact: true }).click();
			await expect(page.getByText('작업 목록을 불러오지 못했습니다.', { exact: true })).toBeVisible();
			await expect(page.locator('main tbody')).toHaveCount(0);
		}
	});
}

test('developer and public data-room first-read failures do not masquerade as empty', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	const fixture = new SupplementaryFixture();
	fixture.isAdmin = false;
	fixture.statuses.set('tokens', 503);
	fixture.statuses.set('public-data-room', 503);
	await prepare(page, fixture);
	await page.goto('/example-co/settings/developer');
	await expect(page.getByText('토큰 목록을 불러오지 못했습니다.', { exact: true }).first()).toBeVisible();
	await expect(page.getByText('아직 만든 토큰이 없습니다.', { exact: true })).toHaveCount(0);
	await page.goto(`/share/${companyID}`);
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(page.getByText(/^(No documents yet\.|보관된 자료가 없습니다\.)$/)).toHaveCount(0);
	await expect(page.getByText('Loading…', { exact: true })).toHaveCount(0);
});
