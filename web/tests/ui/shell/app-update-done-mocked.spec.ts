import { expect, test, type Page } from '@playwright/test';
import { mockBuzzDisabled } from '../messenger/buzz-test-routes';
import { answerCommandWith, insideTheMacApp, invocationsOf } from '../support/iphone-app';

async function openTheAppAfter(page: Page, rememberedVersion: string, runningVersion: string) {
	await mockBuzzDisabled(page);
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await insideTheMacApp(page);
	await page.addInitScript((version) => window.localStorage.setItem('internkim.last-app-version', version), rememberedVersion);
	await answerCommandWith(page, 'plugin:app|version', runningVersion);
	await page.goto('/settings/');
	await expect.poll(() => invocationsOf(page, 'plugin:app|version')).not.toHaveLength(0);
}

test('an app started on a new version says it was updated at the bottom', async ({ page }) => {
	await openTheAppAfter(page, '1.0.0', '1.0.1');
	await expect(page.getByText('앱이 업데이트됐습니다')).toBeVisible();
	await expect(page.getByText('버전 1.0.1')).toBeVisible();
	await page.screenshot({ path: test.info().outputPath('app-update-done.png') });
});

test('an app started on the same version says nothing', async ({ page }) => {
	await openTheAppAfter(page, '1.0.1', '1.0.1');
	await expect.poll(() => page.evaluate(() => window.localStorage.getItem('internkim.last-app-version'))).toBe('1.0.1');
	await expect(page.getByText('앱이 업데이트됐습니다')).toHaveCount(0);
});
