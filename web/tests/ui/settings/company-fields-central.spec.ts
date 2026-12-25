import { expect, test, type Locator, type Page, type Response } from '@playwright/test';
import { centralPlaneAdminClient, exampleCompanyID, exampleCompanySlug, member1Email } from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { phoneWidth } from '../support/screen-widths';

test.describe.configure({ timeout: 60_000 });
test.use({ locale: 'ko-KR' });

const companyPath = `/${exampleCompanySlug}/settings/company`;
const revenueField = { company_id: exampleCompanyID, kind: 'metric', field: 'annualRevenue' };

type StoredField = { category_code: string | null; is_public: boolean };
type Bounds = { x: number; y: number; width: number; height: number };

async function storedRevenueField(): Promise<StoredField> {
	const { data, error } = await centralPlaneAdminClient()
		.from('company_field')
		.select('category_code, is_public')
		.match(revenueField)
		.single<StoredField>();
	if (error) throw error;
	return data;
}

function visibilityBlock(page: Page): Locator {
	return page.getByRole('region', { name: '회사 소개 공개 범위', exact: true });
}

function answerOf(page: Page, tool: string): Promise<Response> {
	return page.waitForResponse(`**/api/v1/tools/${tool}/invoke`);
}

async function boundsOf(control: Locator): Promise<Bounds> {
	const bounds = await control.boundingBox();
	if (!bounds) throw new Error('the control is not drawn');
	return bounds;
}

function areOverlapping(first: Bounds, second: Bounds): boolean {
	const shareColumns = first.x < second.x + second.width && second.x < first.x + first.width;
	const shareLines = first.y < second.y + second.height && second.y < first.y + first.height;
	return shareColumns && shareLines;
}

let revenueFieldBefore: StoredField | undefined;

test.beforeAll(async () => {
	revenueFieldBefore = await storedRevenueField();
});

test.afterAll(async () => {
	if (!revenueFieldBefore) return;
	const { error } = await centralPlaneAdminClient().from('company_field').update(revenueFieldBefore).match(revenueField);
	if (error) throw error;
});

test('an administrator chooses who reads a field and shows it on the public page', async ({ page }) => {
	await signInToTheCentralPlane(page, companyPath, member1Email);
	const category = page.getByRole('button', { name: '매출 열람 분류', exact: true });
	const publicSwitch = page.getByRole('switch', { name: '매출 공개 페이지에 보이기', exact: true });
	const revenue = visibilityBlock(page).getByRole('row').filter({ has: category });
	await expect(category).toHaveText('재무제표·감사보고서', { timeout: 20000 });
	await expect(revenue).toContainText('경영진', { timeout: 20000 });
	await expect(revenue).not.toContainText('구성원');
	await expect(publicSwitch).not.toBeChecked();

	const moved = answerOf(page, 'dataroom_field_update');
	await category.click();
	await page.getByRole('option', { name: '회사소개·연혁·전사 계획', exact: true }).click();
	expect((await moved).status()).toBe(200);
	await expect(revenue).toContainText('구성원');

	const published = answerOf(page, 'dataroom_publication_update');
	await publicSwitch.click();
	expect((await published).status()).toBe(200);
	await expect(publicSwitch).toBeChecked();

	await page.reload();
	await expect(category).toHaveText('회사소개·연혁·전사 계획', { timeout: 20000 });
	await expect(revenue).toContainText('구성원', { timeout: 20000 });
	await expect(publicSwitch).toBeChecked();
	expect(await storedRevenueField()).toEqual({ category_code: 'GP', is_public: true });
});

test('on a phone the public switch of a field stands clear of its category', async ({ page }) => {
	await page.setViewportSize({ width: phoneWidth, height: 844 });
	await signInToTheCentralPlane(page, companyPath, member1Email);
	const fields = visibilityBlock(page).getByRole('listitem');
	await expect(fields.filter({ hasText: '볼 수 있는 서클: ' }).first()).toBeVisible({ timeout: 20000 });
	const filledFieldCount = await fields.count();
	await visibilityBlock(page).getByRole('button', { name: /^아직 값이 없는 필드 \d+개$/ }).click();
	await expect.poll(() => fields.count()).toBeGreaterThan(filledFieldCount);

	for (const field of await fields.all()) {
		const publicSwitch = await boundsOf(field.getByRole('switch'));
		const category = await boundsOf(field.getByRole('button'));
		expect(areOverlapping(publicSwitch, category), await field.innerText()).toBe(false);
	}
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phoneWidth);
});
