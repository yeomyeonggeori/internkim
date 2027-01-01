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

test('an English-language visitor is moved to the English address and finds the same checkouts', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'en-US' });
	await context.route(stripeCheckout, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Stripe</title>' }));
	try {
		const page = await context.newPage();
		await page.goto('/mini');
		await expect(page).toHaveURL(`${baseURL}/en/mini`);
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

async function searchTagsOf(page: Page) {
	const hrefOf = (selector: string) => page.locator(selector).evaluateAll((links) => links.map((link) => new URL(link.getAttribute('href') ?? '').pathname));
	return {
		canonical: await hrefOf('link[rel="canonical"]'),
		korean: await hrefOf('link[hreflang="ko"]'),
		english: await hrefOf('link[hreflang="en"]'),
		unmatched: await hrefOf('link[hreflang="x-default"]'),
		robots: await page.locator('meta[name="robots"]').evaluateAll((tags) => tags.map((tag) => tag.getAttribute('content')))
	};
}

const publicPages = [
	{ address: '/', language: 'ko', heading: 'AI 동료와 쓰는 백오피스', korean: '/', english: '/en' },
	{ address: '/en', language: 'en', heading: 'A back office and AI coworker', korean: '/', english: '/en' },
	{ address: '/mini', language: 'ko', heading: '김미니', korean: '/mini', english: '/en/mini' },
	{ address: '/en/mini', language: 'en', heading: 'Kim mini', korean: '/mini', english: '/en/mini' }
];

test('each public address arrives from the server in its own language and names its counterpart', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, javaScriptEnabled: false, locale: 'ko-KR' });
	try {
		const page = await context.newPage();
		for (const { address, language, heading, korean, english } of publicPages) {
			await page.goto(address);
			await expect(page.locator('html')).toHaveAttribute('lang', language);
			await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
			expect(await searchTagsOf(page)).toEqual({ canonical: [address], korean: [korean], english: [english], unmatched: [korean], robots: [] });
		}
	} finally {
		await context.close();
	}
});

test('the landing page shown at a company address stays out of search', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
	try {
		const page = await context.newPage();
		await page.goto('/samplecompany');
		expect(await searchTagsOf(page)).toEqual({ canonical: [], korean: [], english: [], unmatched: [], robots: ['noindex'] });
	} finally {
		await context.close();
	}
});

test('an English browser is moved with the rest of its link, and a Korean choice holds after a reload', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'en-US' });
	try {
		const page = await context.newPage();
		await page.goto('/mini?from=sample#models');
		await expect(page).toHaveURL(`${baseURL}/en/mini?from=sample#models`);

		await page.getByRole('button', { name: 'Change language' }).click();
		await page.getByRole('menuitemradio', { name: '한국어' }).click();
		await expect(page).toHaveURL(`${baseURL}/mini?from=sample#models`);
		await page.reload();
		await expect(page).toHaveURL(`${baseURL}/mini?from=sample#models`);
		await expect(page.getByRole('heading', { level: 1, name: '김미니' })).toBeVisible();

		await page.getByRole('button', { name: '언어 바꾸기' }).click();
		await page.getByRole('menuitemradio', { name: 'English' }).click();
		await expect(page).toHaveURL(`${baseURL}/en/mini?from=sample#models`);
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	} finally {
		await context.close();
	}
});

test('someone who chose English before the choice was kept in a cookie still reads English', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'ko-KR' });
	await context.addInitScript(() => localStorage.setItem('internkim.locale', 'en'));
	try {
		const page = await context.newPage();
		await page.goto('/mini');
		await expect(page).toHaveURL(`${baseURL}/en/mini`);
		await expect(page.getByRole('heading', { level: 1, name: 'Kim mini' })).toBeVisible();
	} finally {
		await context.close();
	}
});

test('a Korean browser reads on in English from the English address, and signs in in Korean', async ({ browser, baseURL }) => {
	const context = await browser.newContext({ baseURL, locale: 'ko-KR' });
	try {
		const page = await context.newPage();
		await page.goto('/en');
		await page.getByRole('link', { name: 'Pre-order Kim mini' }).click();
		await expect(page).toHaveURL(`${baseURL}/en/mini`);
		await page.getByRole('navigation').getByRole('link', { name: 'Intern Kim' }).click();
		await expect(page).toHaveURL(`${baseURL}/en`);
		await page.getByRole('navigation').getByRole('link', { name: 'Sign in' }).click();
		await expect(page).toHaveURL(/\/assistant\/?$/);
		await expect(page.getByRole('button', { name: '언어 변경' }).first()).toBeVisible();
		await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
	} finally {
		await context.close();
	}
});
