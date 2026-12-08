import { expect, test } from '@playwright/test';
import { mockBuzzDisabled } from '../messenger/buzz-test-routes';

test('claim recovery lets a person go back and enter another email', async ({ page }) => {
	await mockBuzzDisabled(page);
	await page.route('**/admin/api/locale', route => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/api/auth/claim', route => route.fulfill({ json: {} }));
	await page.goto('/auth/claim');
	await page.getByRole('textbox', { name: '이메일', exact: true }).fill('sample@example.com');
	await page.locator('button[type="submit"]').click();
	await expect(page.locator('[data-slot="input-otp-slot"]')).toHaveCount(8);
	await page.getByRole('button', { name: '다른 이메일 쓰기', exact: true }).click();
	await expect(page.getByRole('textbox', { name: '이메일', exact: true })).toBeVisible();
});
