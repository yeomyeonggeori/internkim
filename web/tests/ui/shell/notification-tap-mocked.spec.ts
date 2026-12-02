import { expect, test } from '@playwright/test';
import { mockBuzzDisabled } from '../messenger/buzz-test-routes';
import { insideTheIPhoneApp, tapNotificationOnTheWayBack } from '../support/iphone-app';

test.beforeEach(async ({ page }) => {
	await mockBuzzDisabled(page);
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.setViewportSize({ width: 390, height: 844 });
	await insideTheIPhoneApp(page);
});

test('a notification tapped while the iPhone app comes back to the front opens the page it points at', async ({ page }) => {
	await page.goto('/settings/');

	await tapNotificationOnTheWayBack(page, '/task/');

	await expect(page).toHaveURL(/\/task\/?$/);
});
