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
	await expect(page).toHaveURL(/\/kimmini\/?$/);
}

test('an anonymous Korean visitor reads the Kim mini page and each pre-order opens its Stripe checkout', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'ko-KR' });
	await context.route(stripeCheckout, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Stripe</title>' }));
	try {
		const page = await context.newPage();
		await page.goto('/kimmini');
		await expect(page).toHaveURL(/\/kimmini\/?$/);
		await expect(page.getByRole('heading', { level: 1, name: '김인턴이 설치된 채로 도착하는 작은 컴퓨터' })).toBeVisible();
		await expect(page.getByText('사전구매 진행 중')).toBeVisible();
		await expect(page.getByRole('heading', { name: '꺼내서 세 단계면 끝납니다' })).toBeVisible();
		await expect(page.getByRole('heading', { name: '회사 데이터는 회사 안에' })).toBeVisible();
		await expect(page.getByRole('heading', { name: '모델을 고르세요' })).toBeVisible();
		await expect(page.getByText('$399')).toBeVisible();
		await expect(page.getByText('$699')).toBeVisible();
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
		await page.goto('/kimmini');
		await expect(page.getByRole('heading', { level: 1, name: 'A small computer that arrives with Intern Kim installed' })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Choose a model' })).toBeVisible();
		for (const preorder of preorders) {
			await expectCheckoutOpensInANewTab(page, preorder.english, preorder.checkout);
		}
	} finally {
		await context.close();
	}
});
