import { expect, test } from '@playwright/test';

test('opens the CRM development fixture without the Buzz identity enrollment gate', async ({ page }) => {
	await page.goto('/crm/');

	await expect(page.locator('[data-crm-ready="true"]')).toBeVisible();
	await expect(page.getByRole('dialog', { name: '보안 신원 설정' })).toBeHidden();
});
