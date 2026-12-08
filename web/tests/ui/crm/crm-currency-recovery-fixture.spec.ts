import { expect, test, type Page } from '@playwright/test';
import { prepareWorkspaceLoading, WorkspaceLoadingFixture } from '../shell/workspace-loading-fixture';

class CurrencyFixture extends WorkspaceLoadingFixture {
	baseCurrency = 'KRW';
	readonly rates: Record<string, number> = { 'USD:KRW': 1000, 'KRW:USD': 0.001, 'KRW:EUR': 0.0008, 'USD:EUR': 0.8 };

	override tool(name: string, input: Record<string, unknown>): unknown {
		if (name === 'company_settings_get') return { currencyCode: this.baseCurrency, timeZone: 'Asia/Seoul', name: '예시 회사' };
		return super.tool(name, input);
	}
}

async function openDeals(page: Page, fixture: CurrencyFixture) {
	await prepareWorkspaceLoading(page, fixture);
	await page.route('**/api/currencies', route => route.fulfill({ json: { currencies: [
		{ code: 'KRW', name: 'Korean Won' },
		{ code: 'USD', name: 'US Dollar' },
		{ code: 'EUR', name: 'Euro' }
	] } }));
	await page.route('**/api/currencies/conversion?**', async route => {
		const parameters = new URL(route.request().url()).searchParams;
		const from = parameters.get('from') ?? '';
		const to = parameters.get('to') ?? '';
		const pair = `${from}:${to}`;
		await fixture.waitFor(pair);
		if (fixture.refused.has(pair)) {
			await route.fulfill({ status: 502, json: { error: 'Fixture rate provider unavailable' } });
			return;
		}
		const rate = fixture.rates[pair];
		if (rate === undefined) throw new Error(`Unexpected conversion request: ${pair}`);
		await route.fulfill({ json: { amount: { amount: 1000000 * rate, currency: to }, rate, asOf: '2026-10-06' } });
	});
	await page.goto('/example-co/crm');
	await expect(page.locator('[data-crm-ready="true"]')).toBeVisible();
	await page.getByRole('tab', { name: '거래', exact: true }).click();
	const panel = page.getByRole('tabpanel', { name: '거래', exact: true });
	const row = panel.getByRole('row').filter({ hasText: '협력 제안 1' });
	await expect(row).toBeVisible();
	const amount = row.locator('span.tabular-nums:visible, td.tabular-nums:visible').filter({ hasText: /^[₩$€]/ });
	return { panel, currency: panel.getByLabel('보기 통화', { exact: true }), amount };
}

async function choose(page: Page, code: string) {
	await page.getByRole('tabpanel', { name: '거래', exact: true }).getByLabel('보기 통화', { exact: true }).click();
	await page.getByRole('option', { name: new RegExp(`^${code} `) }).click();
}

test.use({ locale: 'ko-KR', colorScheme: 'light' });

test('failed choice preserves amounts and selected option, with an explicit successful retry', async ({ page }) => {
	const fixture = new CurrencyFixture();
	const { panel, currency, amount } = await openDeals(page, fixture);
	await expect(currency).toHaveText('KRW');
	fixture.hold('KRW:USD');
	fixture.refused.add('KRW:USD');
	await choose(page, 'USD');
	await expect(currency).toHaveText('KRW');
	await expect(amount).toHaveText('₩150만');
	await expect(panel.getByRole('status')).toHaveText('USD 환율 불러오는 중…');
	fixture.release('KRW:USD');
	await expect(panel.getByRole('button', { name: '다시 시도', exact: true })).toBeVisible();
	await expect(panel.getByRole('status')).toContainText('환율을 불러오지 못했습니다.');
	await expect(currency).toHaveText('KRW');
	await expect(amount).toHaveText('₩150만');
	await currency.click();
	await expect(page.getByRole('option', { name: /^KRW / })).toHaveAttribute('aria-selected', 'true');
	await expect(page.getByRole('option', { name: /^USD / })).not.toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('Escape');
	fixture.refused.delete('KRW:USD');
	await panel.getByRole('button', { name: '다시 시도', exact: true }).click();
	await expect(currency).toHaveText('USD');
	await expect(amount).toHaveText('$1.5천');
	await expect(panel.locator('[data-crm-view-currency]').getByRole('status')).toHaveCount(0);
});

test('cancelling a pending choice keeps the previous conversion after its late response', async ({ page }) => {
	const fixture = new CurrencyFixture();
	const { panel, currency, amount } = await openDeals(page, fixture);
	await expect(currency).toHaveText('KRW');
	fixture.hold('KRW:USD');
	await choose(page, 'USD');
	await panel.getByRole('button', { name: '취소', exact: true }).click();
	await expect(currency).toHaveText('KRW');
	await expect(currency).toHaveAttribute('aria-busy', 'false');
	const olderResponse = page.waitForResponse(response => response.url().includes('/api/currencies/conversion?') && new URL(response.url()).searchParams.get('to') === 'USD');
	fixture.release('KRW:USD');
	await olderResponse;
	await expect(currency).toHaveText('KRW');
	await expect(amount).toHaveText('₩150만');
	await expect(panel.locator('[data-crm-view-currency]').getByRole('status')).toHaveCount(0);
});
