import { expect, test, type Page } from '@playwright/test';
import {
	centralPlaneAdminClient,
	exampleCompanyID,
	exampleCompanySlug,
	member1ID,
	member3Email
} from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { insideTheAndroidApp, insideTheIPhoneApp, insideTheMacApp } from '../support/iphone-app';
import { claimABox, releaseTheClaimedBox, type ClaimedBox } from '../../support/a-claimed-box';
import { customerID, subscribeTheCompany, subscriptionID, unsubscribeTheCompany } from './company-subscription';

test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ locale: 'ko-KR' });

const settingsPath = `/${exampleCompanySlug}/settings`;
const keyPaysUntilNextStart = '회사 컴퓨터가 아직 회사 OpenRouter 키로 AI 사용료를 내고 있습니다. 서비스가 다음에 시작하면 크레딧으로 바뀝니다.';
const keyPaysNow = '지금은 회사 OpenRouter 키가 AI 사용료를 냅니다.';

let computer: ClaimedBox | null = null;

async function computerStartedWithItsKey(): Promise<void> {
	computer ??= await claimABox(centralPlaneAdminClient(), exampleCompanyID);
	const { error } = await centralPlaneAdminClient()
		.from('box')
		.update({ holds_model_key: true, uses_own_model_key_at_start: true, model_key_reported_at: new Date().toISOString() })
		.eq('public_key', computer.publicKey);
	if (error) throw new Error(error.message);
}

async function forgetTheComputer(): Promise<void> {
	if (!computer) return;
	await releaseTheClaimedBox(centralPlaneAdminClient(), exampleCompanyID, computer);
	computer = null;
}

async function companyKeyPays(usesOwnModelKey: boolean): Promise<void> {
	const { error } = await centralPlaneAdminClient().from('company').update({ uses_own_model_key: usesOwnModelKey }).eq('id', exampleCompanyID);
	if (error) throw new Error(error.message);
}

async function openBilling(page: Page): Promise<void> {
	await signInToTheCentralPlane(page, `${settingsPath}/billing`);
	await expect(page.getByRole('heading', { name: '사용량 및 결제' })).toBeVisible({ timeout: 20000 });
}

async function subscribeTheCompanyWithUsage(): Promise<void> {
	await subscribeTheCompany();
	const used = await centralPlaneAdminClient().from('company_credit_entry').insert({
		company_id: exampleCompanyID,
		member_id: member1ID,
		credit_kind: 'subscription',
		entry_kind: 'usage',
		credits: -8400
	});
	if (used.error) throw new Error(used.error.message);
}

test.afterAll(async () => {
	await forgetTheComputer();
	await unsubscribeTheCompany();
});

test('an administrator of an unsubscribed company is offered the subscription', async ({ page }) => {
	await openBilling(page);
	await expect(page.getByRole('button', { name: '구독 시작' })).toBeVisible();
	await expect(page.getByText('회사 크레딧', { exact: true })).toHaveCount(0);
	await expect(page.getByText('청구서', { exact: true })).toHaveCount(0);
});

for (const [app, openInsideTheApp] of [['iPhone', insideTheIPhoneApp], ['Android', insideTheAndroidApp]] as const) {
	test(`the ${app} app sells nothing: an unsubscribed company is offered no price, button or link to pay`, async ({ page }) => {
		await openInsideTheApp(page);
		await openBilling(page);
		await expect(page.getByText('이 앱에서는 요금제를 변경할 수 없습니다.')).toBeVisible();
		await expect(page.getByRole('button', { name: /구독|결제/ })).toHaveCount(0);
		await expect(page.getByText(/매달 결제/)).toHaveCount(0);
		expect((await page.evaluate(() => (window as unknown as { tauriInvocations: { command: string }[] }).tauriInvocations)).filter(({ command }) => command.startsWith('plugin:store-purchase'))).toEqual([]);
	});

	test(`the ${app} app shows a subscribed company its plan and credits, with nothing to manage or top up`, async ({ page }) => {
		await subscribeTheCompanyWithUsage();
		await openInsideTheApp(page);
		await openBilling(page);
		await expect(page.getByText('이용 중', { exact: true })).toBeVisible();
		await expect(page.getByText('31,600 남음')).toBeVisible();
		await expect(page.getByText('이 앱에서는 요금제를 변경할 수 없습니다.')).toBeVisible();
		await expect(page.getByRole('button', { name: '결제 관리' })).toHaveCount(0);
		await expect(page.getByRole('button', { name: /충전/ })).toHaveCount(0);
		await unsubscribeTheCompany();
	});
}

test('the Mac app still offers the subscription', async ({ page }) => {
	await insideTheMacApp(page);
	await openBilling(page);
	await expect(page.getByRole('button', { name: '구독 시작' })).toBeVisible();
});

test('an administrator of a company that no longer subscribes still sees what it was billed', async ({ page }) => {
	await page.route('**/api/stripe/invoices', (route) =>
		route.fulfill({
			json: {
				invoices: [
					{
						id: 'in_sample_refunded',
						issuedAt: '2026-10-05T00:00:00.000Z',
						description: '2 × 샘플 구독',
						amount: 40000,
						currency: 'krw',
						status: 'refunded',
						receiptURL: 'https://invoice.example.test/in_sample_refunded'
					}
				]
			}
		})
	);
	await openBilling(page);
	await expect(page.getByRole('button', { name: '구독 시작' })).toBeVisible();
	const invoices = page.locator('[data-slot="card"]').filter({ has: page.getByText('청구서', { exact: true }) });
	await expect(invoices.getByRole('row', { name: /2026.*10.*5.*₩40,000.*환불/ })).toBeVisible();
	await expect(invoices.getByRole('link', { name: '영수증' })).toHaveAttribute('href', 'https://invoice.example.test/in_sample_refunded');
});

test('an administrator of a subscribed company sees the credits and sets one limit for everybody', async ({ page }) => {
	await subscribeTheCompanyWithUsage();
	await openBilling(page);
	await expect(page.getByText('이용 중', { exact: true })).toBeVisible();
	await expect(page.getByText(keyPaysUntilNextStart)).toHaveCount(0);
	await expect(page.getByText(keyPaysNow)).toHaveCount(0);
	await expect(page.getByText('31,600 남음')).toBeVisible();
	await expect(page.getByText('8,400 / 10,000')).toBeVisible();
	await expect(page.getByRole('button', { name: '결제 관리' })).toBeVisible();
	await expect(page.getByText('청구서', { exact: true })).toBeVisible();

	const memberUsage = page.locator('[data-slot="card"]').filter({ has: page.getByText('팀원별 사용량', { exact: true }) });
	await memberUsage.getByLabel('1인 한도').fill('12000');
	await memberUsage.getByRole('button', { name: '저장', exact: true }).click();
	await expect(page.getByText('8,400 / 12,000')).toBeVisible();

	await page.reload();
	await expect(page.getByLabel('1인 한도')).toHaveValue('12000');
});

test('an administrator of a subscribed company is told what members who joined partway add to the next payment', async ({ page }) => {
	await subscribeTheCompanyWithUsage();
	await page.route('**/api/stripe/unbilled', (route) => route.fulfill({ json: { amount: 28500, currency: 'krw' } }));
	await openBilling(page);
	await expect(page.getByText(/중간에 들어온 팀원 몫 ₩28,500은 다음 결제일에 함께 청구됩니다\. 그 전에 해지하면 구독이 끝날 때 청구됩니다\./)).toBeVisible();
});

test('an administrator of a subscribed company with nothing waiting to be billed is told nothing about it', async ({ page }) => {
	await subscribeTheCompanyWithUsage();
	await page.route('**/api/stripe/unbilled', (route) => route.fulfill({ json: { amount: 0, currency: null } }));
	await openBilling(page);
	await expect(page.getByRole('button', { name: '결제 관리' })).toBeVisible();
	await expect(page.getByText(/중간에 들어온 팀원 몫/)).toHaveCount(0);
});

test('a member sees their own usage as a share and nothing of the billing', async ({ page }) => {
	await signInToTheCentralPlane(page, `${settingsPath}/usage`, member3Email);
	await expect(page.getByText('내 사용량', { exact: true })).toBeVisible({ timeout: 20000 });
	await expect(page.getByText('0% 사용')).toBeVisible();
	await expect(page.getByRole('heading', { name: '사용량 및 결제' })).toHaveCount(0);
});

test('a member who comes back to settings sees the usage section before the credits are read again', async ({ page }) => {
	await signInToTheCentralPlane(page, `${settingsPath}/usage`, member3Email);
	await expect(page.getByText('0% 사용')).toBeVisible({ timeout: 20000 });
	let releaseTheCredits = (): void => undefined;
	const creditsAreHeld = new Promise<void>((release) => {
		releaseTheCredits = release;
	});
	await page.route('**/api/v1/tools/company_credits_get/invoke', async (route) => {
		await creditsAreHeld;
		await route.continue();
	});
	const creditsAsked = page.waitForRequest('**/api/v1/tools/company_credits_get/invoke', { timeout: 20000 });
	await page.reload();
	await creditsAsked;
	await expect(page.getByRole('navigation', { name: '설정', exact: true }).getByRole('link', { name: '사용량', exact: true })).toBeVisible();
	await expect(page.getByText('0% 사용')).toBeVisible();
	releaseTheCredits();
});

test('an administrator whose card was declined is not offered a second subscription', async ({ page }) => {
	const declined = await centralPlaneAdminClient().rpc('company_subscription_changed', {
		target_company: exampleCompanyID,
		target_customer: customerID,
		target_subscription: subscriptionID,
		target_status: 'past_due',
		status_at: new Date().toISOString()
	});
	if (declined.error) throw new Error(declined.error.message);
	await openBilling(page);
	await expect(page.getByText('결제 확인 필요', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: '구독 시작' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: '결제 관리' })).toBeVisible();
});

test('a subscribed company whose computer still runs on its key is told the subscription is active and when credits take over', async ({ page }) => {
	await subscribeTheCompany();
	await companyKeyPays(false);
	await computerStartedWithItsKey();
	await openBilling(page);
	await expect(page.getByText('이용 중', { exact: true })).toBeVisible();
	await expect(page.getByText('결제 확인 필요', { exact: true })).toHaveCount(0);
	await expect(page.getByText(keyPaysUntilNextStart)).toBeVisible();
	await expect(page.getByText(keyPaysNow)).toHaveCount(0);
	await expect(page.getByText('회사 크레딧', { exact: true })).toBeVisible();
	await expect(page.getByText('자동 충전', { exact: true })).toBeVisible();
	await expect(page.getByText('팀원별 사용량', { exact: true })).toBeVisible();
});

test('a subscribed company an operator set to pay with its key is told the key pays now', async ({ page }) => {
	await subscribeTheCompany();
	await companyKeyPays(true);
	await computerStartedWithItsKey();
	await openBilling(page);
	await expect(page.getByText('이용 중', { exact: true })).toBeVisible();
	await expect(page.getByText(keyPaysNow)).toBeVisible();
	await expect(page.getByText(keyPaysUntilNextStart)).toHaveCount(0);
});

test('a subscribed company that spent the period\'s credits is told the subscription is active and that nothing is left', async ({ page }) => {
	await forgetTheComputer();
	await subscribeTheCompany();
	const spent = await centralPlaneAdminClient()
		.from('company')
		.update({ subscription_credits: 0, permanent_credits: 0 })
		.eq('id', exampleCompanyID);
	if (spent.error) throw new Error(spent.error.message);
	await openBilling(page);
	await expect(page.getByText('이용 중', { exact: true })).toBeVisible();
	await expect(page.getByText('결제 확인 필요', { exact: true })).toHaveCount(0);
	await expect(page.getByText('0 남음', { exact: true })).toBeVisible();
	await expect(page.getByText('자동 충전', { exact: true })).toBeVisible();
});

test('an administrator reads what the company keeps in file storage, with no limit where nobody is billed', async ({ page }) => {
	await openBilling(page);
	await expect(page.getByText('파일 보관', { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/ 사용 · 한도 없음$/)).toBeVisible();
});

test('an administrator is told when file storage is full and when kept attachments leave after the subscription ended', async ({ page }) => {
	const storage = { keptBytes: 100_000_000_000, countedAt: '2026-12-15T18:17:00.000Z', capacityBytes: 100_000_000_000, subscriptionEndedAt: '', keptUntil: '' };
	let answered = storage;
	await page.route('**/api/v1/tools/company_file_storage_get/invoke', (route) =>
		route.fulfill({ json: { tool: 'company_file_storage_get', result: answered } })
	);
	await openBilling(page);
	await expect(page.getByText(/^100\s?GB \/ 100\s?GB$/)).toBeVisible();
	await expect(page.getByText(/^가득 찼습니다\. 새 메신저 첨부는 7일 동안만 남고/)).toBeVisible();
	answered = { ...storage, keptBytes: 12_000_000_000, subscriptionEndedAt: '2026-12-01T00:00:00.000Z', keptUntil: '2027-03-01T00:00:00.000Z' };
	await page.reload();
	await expect(page.getByText(/^구독이 2026년 12월 1일에 끝났습니다\. 보관한 메신저 첨부는 2027년 3월 1일에 파일 저장소에서 지웁니다\./)).toBeVisible({ timeout: 20000 });
});
