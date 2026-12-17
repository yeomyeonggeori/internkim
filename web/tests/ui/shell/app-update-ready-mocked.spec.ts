import { expect, test, type Page } from '@playwright/test';
import { mockBuzzDisabled } from '../messenger/buzz-test-routes';
import { answerCommandWith, insideTheMacApp, invocationsOf, refuseCommand } from '../support/iphone-app';

test.beforeEach(async ({ page }) => {
	await mockBuzzDisabled(page);
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await insideTheMacApp(page);
	await answerCommandWith(page, 'plugin:updater|check', { rid: 1, currentVersion: '1.0.0', version: '1.0.1', rawJson: {} });
});

async function installTheUpdate(page: Page) {
	await page.goto('/settings/');
	await page.getByRole('button', { name: '앱 업데이트 1.0.1' }).click();
	const dialog = page.getByRole('alertdialog', { name: '업데이트 준비 완료' });
	await expect(dialog).toBeVisible();
	return dialog;
}

test('an installed update asks in the middle of the window and restarts the app', async ({ page }) => {
	const dialog = await installTheUpdate(page);
	await page.screenshot({ path: test.info().outputPath('app-update-ready.png') });
	expect(await invocationsOf(page, 'plugin:process|restart')).toHaveLength(0);

	await dialog.getByRole('button', { name: '지금 다시 시작' }).click();
	await expect.poll(() => invocationsOf(page, 'plugin:process|restart')).toHaveLength(1);
});

test('putting the restart off closes the question and leaves the app running', async ({ page }) => {
	const dialog = await installTheUpdate(page);
	await dialog.getByRole('button', { name: '나중에' }).click();
	await expect(dialog).toBeHidden();
	expect(await invocationsOf(page, 'plugin:process|restart')).toHaveLength(0);
	await page.getByRole('link', { name: '업무', exact: true }).click();
	await expect(page).toHaveURL(/\/task\/?$/);
});

test('a restart the app refuses is told to the person', async ({ page }) => {
	const dialog = await installTheUpdate(page);
	await refuseCommand(page, 'plugin:process|restart');
	await dialog.getByRole('button', { name: '지금 다시 시작' }).click();
	await expect(page.getByText('앱을 업데이트하지 못했습니다. 잠시 후 다시 시도해 주세요.')).toBeVisible();
});
