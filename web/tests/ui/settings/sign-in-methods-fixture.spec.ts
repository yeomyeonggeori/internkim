import { expect, test, type Page } from '@playwright/test';
import { prepareWorkspaceLoading, WorkspaceLoadingFixture } from '../shell/workspace-loading-fixture';

type StoredPasskey = { id: string; friendly_name: string; created_at: string; last_used_at: string | null };
type AllowedApp = { client: { id: string; name: string; uri: string; logo_uri: string }; scopes: string[]; granted_at: string };
type SignInRecord = { passkeys: StoredPasskey[]; apps: AllowedApp[]; permissions?: Record<string, string>; areAppsRefused?: boolean };

const laptop: StoredPasskey = { id: 'passkey-laptop', friendly_name: '회사 노트북', created_at: '2026-03-04T03:00:00Z', last_used_at: '2026-10-05T03:00:00Z' };
const phone: StoredPasskey = { id: 'passkey-phone', friendly_name: '예시 휴대폰', created_at: '2026-05-11T03:00:00Z', last_used_at: null };

function allowed(id: string, name: string): AllowedApp {
	return { client: { id, name, uri: `https://${id}.example.com`, logo_uri: '' }, scopes: ['openid'], granted_at: '2026-09-02T03:00:00Z' };
}

test.use({ locale: 'ko-KR' });

async function openSecurity(page: Page, record: SignInRecord): Promise<void> {
	await prepareWorkspaceLoading(page, new WorkspaceLoadingFixture());
	await page.route('**/api/v1/tokens', (route) => route.fulfill({ json: { tokens: [] } }));
	await page.route('**/api/member/connected-app?*', (route) => route.fulfill({ json: {} }));
	await page.route('**/api/member/connected-app', async (route) => {
		const request = route.request();
		if (request.method() === 'PUT') {
			const { clientID, permission } = request.postDataJSON();
			record.permissions = { ...record.permissions, [clientID]: permission };
		}
		return route.fulfill({ json: { permissions: record.permissions ?? {} } });
	});
	await page.route('http://127.0.0.1:56801/auth/v1/**', async (route) => {
		const request = route.request();
		const address = new URL(request.url());
		if (address.pathname === '/auth/v1/passkeys') return route.fulfill({ json: record.passkeys });
		if (address.pathname.startsWith('/auth/v1/passkeys/') && request.method() === 'DELETE') {
			record.passkeys = record.passkeys.filter((passkey) => !address.pathname.endsWith(`/${passkey.id}`));
			return route.fulfill({ status: 204 });
		}
		if (address.pathname !== '/auth/v1/user/oauth/grants') return route.fallback();
		if (record.areAppsRefused) return route.fulfill({ status: 503, json: { message: 'refused by the fixture' } });
		if (request.method() === 'DELETE') {
			record.apps = record.apps.filter((app) => app.client.id !== address.searchParams.get('client_id'));
			return route.fulfill({ status: 204 });
		}
		return route.fulfill({ json: record.apps });
	});
	await page.goto('/example-co/settings/security/');
}

function blockNamed(page: Page, name: string) {
	return page.getByRole('region', { name, exact: true });
}

test('passkeys and the password are one list, and a removed passkey leaves it', async ({ page }) => {
	const record: SignInRecord = { passkeys: [laptop, phone], apps: [] };
	await openSecurity(page, record);
	const methods = blockNamed(page, '로그인 방법');

	await expect(methods.getByText('회사 노트북', { exact: true })).toBeVisible({ timeout: 20000 });
	await expect(methods.getByText('예시 휴대폰', { exact: true })).toBeVisible();
	await expect(methods.getByLabel('현재 비밀번호', { exact: true })).toBeVisible();
	await expect(methods.getByLabel('새 비밀번호', { exact: true })).toBeVisible();
	await expect(methods.getByLabel('새 비밀번호 확인', { exact: true })).toBeVisible();

	await methods.getByRole('button', { name: '회사 노트북 패스키 삭제', exact: true }).click();

	await expect(page.getByText('패스키를 삭제했습니다.', { exact: true })).toBeVisible();
	await expect(methods.getByText('회사 노트북', { exact: true })).toHaveCount(0);
	await expect(methods.getByText('예시 휴대폰', { exact: true })).toBeVisible();
});

test('connected apps show only while one is allowed, and the last one takes the list with it', async ({ page }) => {
	const record: SignInRecord = { passkeys: [], apps: [allowed('sample-app', '예시 앱')] };
	await openSecurity(page, record);
	const connectedApps = blockNamed(page, '연결된 앱');

	await expect(connectedApps.getByRole('listitem').filter({ hasText: '예시 앱' })).toBeVisible({ timeout: 20000 });
	await connectedApps.getByRole('button', { name: '예시 앱 연결 끊기', exact: true }).click();

	await expect(page.getByText('앱 연결을 끊었습니다.', { exact: true })).toBeVisible();
	await expect(connectedApps).toHaveCount(0);
	await expect(blockNamed(page, '로그인 방법')).toBeVisible();
});

test('what a connected app may do is shown and changed where the app is listed', async ({ page }) => {
	const record: SignInRecord = { passkeys: [], apps: [allowed('sample-app', '예시 앱')], permissions: { 'sample-app': 'write' } };
	await openSecurity(page, record);
	const permission = blockNamed(page, '연결된 앱').getByRole('button', { name: '예시 앱이(가) 할 수 있는 일', exact: true });

	await expect(permission).toHaveText('읽기와 쓰기', { timeout: 20000 });
	await permission.click();
	await page.getByRole('option', { name: '읽기, 쓰기, 삭제', exact: true }).click();

	await expect(page.getByText('앱이 할 수 있는 일을 바꿨습니다.', { exact: true })).toBeVisible();
	await expect(permission).toHaveText('읽기, 쓰기, 삭제');
	expect(record.permissions).toEqual({ 'sample-app': 'delete' });
});

test('connected apps that could not be read say so, since a missing list looks like none', async ({ page }) => {
	await openSecurity(page, { passkeys: [], apps: [], areAppsRefused: true });

	await expect(page.locator('[data-slot="notice"]').filter({ hasText: '연결된 앱을 불러오지 못했습니다.' })).toBeVisible({ timeout: 20000 });
	await expect(blockNamed(page, '연결된 앱')).toHaveCount(0);
});
