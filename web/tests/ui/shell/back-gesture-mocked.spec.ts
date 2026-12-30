import { expect, test } from '@playwright/test';
import { mockBuzzDisabled } from '../messenger/buzz-test-routes';
import { insideTheIPhoneApp, lastBackGestureChoice } from '../support/iphone-app';

test.beforeEach(async ({ page }) => {
	await mockBuzzDisabled(page);
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await insideTheIPhoneApp(page);
});

test('the iOS app keeps its back swipe off below More on a phone, where the page follows the finger itself', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/settings/setup');
	await expect(page.locator('html[data-hydrated]')).toBeAttached();
	await expect.poll(() => lastBackGestureChoice(page)).toBe(false);
});

test('the iOS app keeps its back swipe off on main pages and on below them on a tablet', async ({ page }) => {
	await page.setViewportSize({ width: 820, height: 1180 });
	await page.goto('/task/');
	await expect.poll(() => lastBackGestureChoice(page)).toBe(false);

	await page.goto('/settings/setup');
	await expect.poll(() => lastBackGestureChoice(page)).toBe(true);

	await page.getByRole('link', { name: '업무', exact: true }).click();
	await expect(page).toHaveURL(/\/task\/?$/);
	await expect.poll(() => lastBackGestureChoice(page)).toBe(false);
});
