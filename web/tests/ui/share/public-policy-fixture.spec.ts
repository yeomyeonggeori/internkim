import { expect, test } from '@playwright/test';

test('an anonymous visitor can read the policy without JavaScript or a company login', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, javaScriptEnabled: false, locale: 'ko-KR' });
	try {
		const page = await context.newPage();
		await page.goto('/');
		await page.getByRole('link', { name: '개인정보처리방침' }).click();
		await expect(page).toHaveURL(/\/share\/privacy-policy\/?$/);
		await expect(page.getByRole('heading', { level: 1, name: '개인정보처리방침' })).toBeVisible();
		await expect(page.getByRole('heading', { name: '보관과 삭제' })).toBeVisible();
		await expect(page.getByText(/앱 연결을 해제하거나 해당 회원 레코드가 삭제될 때까지.*30일/)).toBeVisible();
		const contact = page.locator('address a[href^="mailto:"]');
		await expect(contact).toBeVisible();
		const alias = await context.request.get('/privacy', { maxRedirects: 0 });
		expect(alias.status()).toBe(308);
		expect(new URL(alias.headers().location, baseURL).pathname).toBe('/share/privacy-policy');
	} finally {
		await context.close();
	}
});

test('the signup form links to the policy and an English-language browser can read it', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('internkim.locale', 'en'));
	await page.goto('/auth/claim?new-company=1');
	const link = page.getByRole('link', { name: 'Privacy policy' });
	await expect(link).toHaveAttribute('href', '/share/privacy-policy');
	await page.goto('/privacy');
	await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Retention and deletion' })).toBeVisible();
	await expect(page.getByText(/until you disconnect the app or your workspace membership record is deleted, which can be longer than 30 days/)).toBeVisible();
});
