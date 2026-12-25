import { expect, test, type Page } from '@playwright/test';
import { insideTheIPhoneApp, insideTheMacApp, invocationsOf, refuseCommand } from '../support/iphone-app';
import { answerThatTheMemberConsented } from '../support/member-consent';

const memberID = '10000000-0000-4000-8000-000000000001';
const companyID = '20000000-0000-4000-8000-000000000001';
const email = 'member@example.com';

test.use({ locale: 'ko-KR' });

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
	await answerThatTheMemberConsented(page);
}

async function answerPushDevice(page: Page): Promise<void> {
	await page.route('**/api/member/push-device', (route) =>
		route.fulfill({ json: { serverKey: 'BSampleServerKey', isServerKeyVaulted: true, hasClaimedDevice: false } })
	);
	await page.route('**/api/v1/tools/*/invoke', (route) => route.fulfill({ status: 503, json: { error: 'no fixture' } }));
}

async function blockNotificationsInTheBrowser(page: Page): Promise<void> {
	await page.addInitScript(() => {
		Object.defineProperty(Notification, 'permission', { get: () => 'denied', configurable: true });
		Notification.requestPermission = async () => 'denied';
	});
}

async function holdNotificationPermission(page: Page, isGranted: boolean): Promise<void> {
	await page.evaluate((granted) => Reflect.set(window, 'isNotificationGranted', granted), isGranted);
}

async function blockNotificationsOnTheDevice(page: Page): Promise<void> {
	await page.addInitScript(() => {
		Reflect.set(window, 'isNotificationGranted', false);
		const internals: { invoke: (command: string, ...rest: unknown[]) => Promise<unknown> } = Reflect.get(window, '__TAURI_INTERNALS__');
		const invokeInTheApp = internals.invoke;
		internals.invoke = async (command, ...rest) => {
			const answered = await invokeInTheApp(command, ...rest);
			if (command === 'plugin:notifications|is_permission_granted') return Reflect.get(window, 'isNotificationGranted');
			if (command === 'plugin:notifications|register_for_push_notifications') return 'sample-device-token';
			return answered;
		};
	});
}

const apps = [
	{ name: 'iPhone', enter: insideTheIPhoneApp, command: 'plugin:attendance-widget|open_settings' },
	{ name: 'Mac', enter: insideTheMacApp, command: 'plugin:opener|open_url' }
];

for (const app of apps) {
	test(`the ${app.name} app opens the settings and turns notifications on when the person comes back`, async ({ page }) => {
		await answerPushDevice(page);
		await signInAsMember(page);
		await app.enter(page);
		await blockNotificationsOnTheDevice(page);

		await page.goto('/example-co/settings/notifications/');
		await expect(page.getByText('이 기기가 이 앱의 알림을 막고 있습니다.', { exact: false })).toBeVisible();
		await page.getByRole('switch', { name: '이 기기에서 알림 받기' }).click();

		const dialog = page.getByRole('alertdialog', { name: '알림이 꺼져 있어요' });
		await dialog.getByRole('button', { name: '설정으로 이동' }).click();
		await expect.poll(async () => (await invocationsOf(page, app.command)).length).toBe(1);
		expect(await invocationsOf(page, 'plugin:notifications|request_permission')).toEqual([]);

		await holdNotificationPermission(page, true);
		await page.evaluate(() => window.dispatchEvent(new Event('focus')));
		await expect(dialog).toBeHidden();
		await expect(page.getByRole('button', { name: '테스트 알림 보내기' })).toBeVisible();
	});
}

test('an app too old to open the settings says where to allow notifications', async ({ page }) => {
	await answerPushDevice(page);
	await signInAsMember(page);
	await insideTheMacApp(page);
	await blockNotificationsOnTheDevice(page);

	await page.goto('/example-co/settings/notifications/');
	await page.getByRole('switch', { name: '이 기기에서 알림 받기' }).click();
	const dialog = page.getByRole('alertdialog', { name: '알림이 꺼져 있어요' });
	await expect(dialog).toBeVisible();
	await refuseCommand(page, 'plugin:opener|open_url');
	await dialog.getByRole('button', { name: '설정으로 이동' }).click();

	await expect(dialog.getByText('설정 > 알림에서 허용해 주세요.', { exact: false })).toBeVisible();
	await expect(dialog.getByRole('button', { name: '설정으로 이동' })).toHaveCount(0);
});

test('a browser that blocks notifications explains where to allow them instead of failing to save', async ({ page }) => {
	await answerPushDevice(page);
	await signInAsMember(page);
	await blockNotificationsInTheBrowser(page);

	await page.goto('/example-co/settings/notifications/');
	await expect(page.getByText('브라우저가 이 사이트의 알림을 막고 있습니다.', { exact: false })).toBeVisible();
	await page.getByRole('switch', { name: '이 기기에서 알림 받기' }).click();

	const dialog = page.getByRole('alertdialog', { name: '알림이 꺼져 있어요' });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByText('주소창 옆 설정에서 허용해 주세요.', { exact: false })).toBeVisible();
	await expect(dialog.getByRole('button', { name: '설정으로 이동' })).toHaveCount(0);
	await expect(page.getByText('알림 설정을 저장하지 못했습니다.')).toHaveCount(0);

	await dialog.getByRole('button', { name: '닫기' }).click();
	await expect(dialog).toBeHidden();
});
