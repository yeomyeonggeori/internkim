import { expect, test } from '@playwright/test';

test('an anonymous visitor can read the terms without JavaScript or a company login', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, javaScriptEnabled: false, locale: 'ko-KR' });
	try {
		const page = await context.newPage();
		await page.goto('/');
		await page.getByRole('link', { name: '이용약관' }).click();
		await expect(page).toHaveURL(/\/terms\/?$/);
		await expect(page.getByRole('heading', { level: 1, name: '이용약관' })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'AI 답변' })).toBeVisible();
		await expect(page.locator('time[datetime="2026-12-10"]')).toBeVisible();
		await expect(page.locator('address a[href^="mailto:"]')).toBeVisible();
	} finally {
		await context.close();
	}
});

test('the signup form links to the terms and an English-language browser can read them', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('internkim.locale', 'en'));
	await page.goto('/auth/claim?new-company=1');
	const link = page.getByRole('link', { name: 'Terms of service' });
	await expect(link).toHaveAttribute('href', '/terms');
	await page.goto('/terms');
	await expect(page.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Paid plans and credits' })).toBeVisible();
	await expect(page.getByText(/Purchases made through the App Store follow Apple’s terms/)).toBeVisible();
});
