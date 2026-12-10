import { expect, test, type Page } from '@playwright/test';

const stripeCheckout = 'https://buy.stripe.com/**';

const preorders = [
	{ korean: '4GB 사전구매', english: 'Pre-order 4GB', checkout: 'https://buy.stripe.com/3cIaEXaaO1mrdNIeWh3cc07' },
	{ korean: '16GB 사전구매', english: 'Pre-order 16GB', checkout: 'https://buy.stripe.com/28E3cv82G2qvaBw7tP3cc09' }
];

async function expectCheckoutOpensInANewTab(page: Page, linkName: string, checkout: string) {
	const link = page.getByRole('link', { name: linkName });
	await expect(link).toHaveAttribute('href', checkout);
	await expect(link).toHaveAttribute('target', '_blank');
	const [checkoutTab] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
	await checkoutTab.waitForLoadState('domcontentloaded');
	expect(checkoutTab.url()).toBe(checkout);
	await checkoutTab.close();
	await expect(page).toHaveURL(/\/mini\/?$/);
}

test('an anonymous Korean visitor reads the Kim mini page and each pre-order opens its Stripe checkout', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'ko-KR' });
	await context.route(stripeCheckout, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Stripe</title>' }));
	try {
		const page = await context.newPage();
		await page.goto('/mini');
		await expect(page).toHaveURL(/\/mini\/?$/);
		await expect(page.getByRole('heading', { level: 1, name: '김미니' })).toBeVisible();
		await expect(page.getByText('김인턴에 맞춰 만든 미니 컴퓨터', { exact: false })).toBeVisible();
		await expect(page.getByRole('heading', { name: '꺼내서 세 단계면 끝납니다' })).toBeVisible();
		await expect(page.getByRole('heading', { name: '회사 데이터는 회사 안에' })).toBeVisible();
		await expect(page.getByRole('heading', { name: '어떤 김미니가 맞을까요?' })).toBeVisible();
		await expect(page.getByText('$399', { exact: true })).toBeVisible();
		await expect(page.getByText('$699', { exact: true })).toBeVisible();
		for (const preorder of preorders) {
			await expectCheckoutOpensInANewTab(page, preorder.korean, preorder.checkout);
		}
	} finally {
		await context.close();
	}
});

test('an English-language visitor reads the page in English with the same checkouts', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL });
	await context.addInitScript(() => localStorage.setItem('internkim.locale', 'en'));
	await context.route(stripeCheckout, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Stripe</title>' }));
	try {
		const page = await context.newPage();
		await page.goto('/mini');
		await expect(page.getByRole('heading', { level: 1, name: 'Kim mini' })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Which Kim mini is right for you?' })).toBeVisible();
		for (const preorder of preorders) {
			await expectCheckoutOpensInANewTab(page, preorder.english, preorder.checkout);
		}
	} finally {
		await context.close();
	}
});

test('the old address answers with the new one', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'ko-KR' });
	try {
		const page = await context.newPage();
		await page.goto('/kimmini');
		await expect(page).toHaveURL(/\/mini\/?$/);
		await expect(page.getByRole('heading', { level: 1, name: '김미니' })).toBeVisible();
	} finally {
		await context.close();
	}
});

test('the landing page leads a visitor to the Kim mini page', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'ko-KR' });
	try {
		const page = await context.newPage();
		await page.goto('/');
		await page.getByRole('link', { name: '김미니 사전구매' }).click();
		await expect(page).toHaveURL(/\/mini\/?$/);
	} finally {
		await context.close();
	}
});
