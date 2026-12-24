import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { centralPlaneAdminClient, exampleCompanyID, exampleCompanySlug } from '../support/central-test-utils';
import { everyScreen } from '../support/screen-widths';

test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ locale: 'ko-KR' });

const projectNumbers = { name: '프로젝트 번호', matcher: 'regex', pattern: 'PRJ-[0-9]{4}', action: 'mask' };

let companyRulesBeforeTheSpec: Record<string, unknown> = {};

async function companyRules(): Promise<Record<string, unknown>> {
	const company = await centralPlaneAdminClient().from('company').select('rules').eq('id', exampleCompanyID).single();
	if (company.error) throw new Error(company.error.message);
	return company.data.rules;
}

async function forgetTheModelRules(): Promise<void> {
	const forgotten = await centralPlaneAdminClient().from('company_model_rule').delete().eq('company_id', exampleCompanyID);
	if (forgotten.error) throw new Error(forgotten.error.message);
}

async function keepTheProjectNumbers(): Promise<void> {
	const kept = await centralPlaneAdminClient().from('company_model_rule').insert({ company_id: exampleCompanyID, ...projectNumbers });
	if (kept.error) throw new Error(kept.error.message);
}

async function openDataProtection(page: Page): Promise<void> {
	await signInToTheCentralPlane(page, `/${exampleCompanySlug}/settings/data-protection`);
	await expect(page.getByRole('heading', { name: '데이터 보호', exact: true, level: 1 })).toBeVisible({ timeout: 20000 });
}

function zeroDataRetention(page: Page): Locator {
	return page.getByRole('region', { name: 'AI 업체의 데이터 처리', exact: true }).getByRole('switch', { name: '데이터 미보관', exact: true });
}

function modelRules(page: Page): Locator {
	return page.getByRole('region', { name: '모델에 보내지 않는 내용', exact: true });
}

async function startAdding(page: Page): Promise<Locator> {
	await modelRules(page).getByRole('button', { name: '규칙 추가', exact: true }).click();
	return page.getByRole('dialog', { name: '규칙 추가', exact: true });
}

async function startEditing(page: Page, ruleName: string): Promise<Locator> {
	await modelRules(page).getByRole('button', { name: `${ruleName} 규칙 고치기`, exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '규칙 고치기', exact: true });
	await expect(dialog.getByLabel('이름', { exact: true })).toHaveValue(ruleName);
	return dialog;
}

async function save(dialog: Locator): Promise<void> {
	await dialog.getByRole('button', { name: '저장', exact: true }).click();
}

async function expectTheRule(page: Page, words: string[]): Promise<void> {
	const rule = modelRules(page).getByRole('listitem');
	await expect(rule).toHaveCount(1);
	for (const word of words) await expect(rule.getByText(word, { exact: true })).toBeVisible();
}

test.beforeAll(async () => {
	companyRulesBeforeTheSpec = await companyRules();
});

test.beforeEach(forgetTheModelRules);

test.afterAll(async () => {
	await forgetTheModelRules();
	const restored = await centralPlaneAdminClient().from('company').update({ rules: companyRulesBeforeTheSpec }).eq('id', exampleCompanyID);
	if (restored.error) throw new Error(restored.error.message);
});

test('an administrator turns zero data retention on and off, and each choice is kept', async ({ page }) => {
	await openDataProtection(page);
	await expect(zeroDataRetention(page)).not.toBeChecked({ timeout: 20000 });

	for (const isOn of [true, false]) {
		await zeroDataRetention(page).click();
		await expect(page.getByText('저장했습니다.', { exact: true })).toBeVisible();
		await page.reload();
		await expect(zeroDataRetention(page)).toBeChecked({ checked: isOn, timeout: 20000 });
	}
});

test('a data policy that is not saved goes back to the stored choice and says so', async ({ page }) => {
	await page.route('**/api/v1/tools/company_settings_update/invoke', (route) => route.fulfill({ status: 503, json: { message: 'refused by the test' } }));
	await openDataProtection(page);
	await zeroDataRetention(page).click({ timeout: 20000 });
	await expect(page.getByText('설정을 저장하지 못했습니다.', { exact: true })).toBeVisible();
	await expect(zeroDataRetention(page)).not.toBeChecked();
	await expect(zeroDataRetention(page)).toBeEnabled();
});

for (const width of everyScreen) {
	test(`a pattern rule is added, changed and removed at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await openDataProtection(page);
		await expect(modelRules(page).getByText('규칙이 없습니다.', { exact: true })).toBeVisible({ timeout: 20000 });

		const adding = await startAdding(page);
		await adding.getByLabel('이름', { exact: true }).fill('프로젝트 번호');
		await adding.getByLabel('패턴', { exact: true }).fill('PRJ-[0-9]{4}');
		await save(adding);
		await expect(adding).toBeHidden();
		await expect(page.getByText('규칙을 저장했습니다.', { exact: true })).toBeVisible();
		await expectTheRule(page, ['프로젝트 번호', '정규식', '가림', 'PRJ-[0-9]{4}']);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

		const editing = await startEditing(page, '프로젝트 번호');
		await expect(editing.getByRole('radio', { name: 'Jev 판단', exact: true })).toBeDisabled();
		await editing.getByLabel('패턴', { exact: true }).fill('PRJ-[0-9]{5}');
		await save(editing);
		await expect(editing).toBeHidden();
		await page.reload();
		await expectTheRule(page, ['프로젝트 번호', 'PRJ-[0-9]{5}']);

		const removing = await startEditing(page, '프로젝트 번호');
		await removing.getByRole('button', { name: '삭제', exact: true }).click();
		const confirmation = page.getByRole('alertdialog', { name: '이 규칙을 삭제할까요?', exact: true });
		await confirmation.getByRole('button', { name: '취소', exact: true }).click();
		await expect(confirmation).toBeHidden();
		await removing.getByRole('button', { name: '삭제', exact: true }).click();
		await confirmation.getByRole('button', { name: '삭제', exact: true }).click();
		await expect(removing).toBeHidden();
		await expect(modelRules(page).getByText('규칙이 없습니다.', { exact: true })).toBeVisible();
		await page.reload();
		await expect(modelRules(page).getByText('규칙이 없습니다.', { exact: true })).toBeVisible({ timeout: 20000 });
	});
}

test('a rule that Jev judges blocks what its description says, or only logs it', async ({ page }) => {
	await openDataProtection(page);
	const adding = await startAdding(page);
	await adding.getByLabel('이름', { exact: true }).fill('계약 금액');
	await adding.getByRole('radio', { name: 'Jev 판단', exact: true }).click();
	await adding.getByLabel('설명', { exact: true }).fill('미공개 계약 금액');
	await expect(adding.getByRole('radio', { name: '막기', exact: true })).toBeChecked();
	await save(adding);
	await expectTheRule(page, ['계약 금액', 'Jev 판단', '막기', '미공개 계약 금액']);

	const editing = await startEditing(page, '계약 금액');
	await editing.getByRole('radio', { name: '기록만', exact: true }).click();
	await save(editing);
	await expect(editing).toBeHidden();
	await expectTheRule(page, ['계약 금액', 'Jev 판단', '기록만', '미공개 계약 금액']);
});

test('an unfinished or refused rule says what is wrong and keeps what was typed', async ({ page }) => {
	await keepTheProjectNumbers();
	await openDataProtection(page);
	const adding = await startAdding(page);
	const pattern = adding.getByLabel('패턴', { exact: true });
	await save(adding);
	await expect(adding.getByText('이름을 입력하세요.', { exact: true })).toBeVisible();
	await expect(adding.getByText('패턴을 입력하세요.', { exact: true })).toBeVisible();

	await adding.getByLabel('이름', { exact: true }).fill('프로젝트 번호');
	await pattern.fill('PRJ-[0-9');
	await expect(adding.getByText('올바른 정규식이 아닙니다.', { exact: true })).toBeVisible();
	await pattern.fill('PRJ-[A-Z]{2}');
	await save(adding);
	await expect(adding.getByText('규칙을 저장하지 못했습니다.', { exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(pattern).toHaveValue('PRJ-[A-Z]{2}');

	await adding.getByRole('button', { name: '취소', exact: true }).click();
	await expect(adding).toBeHidden();
	await expectTheRule(page, ['프로젝트 번호', 'PRJ-[0-9]{4}']);
});

test('rules that cannot be read say so, and none can be added', async ({ page }) => {
	await page.route('**/api/v1/tools/company_model_rule_list/invoke', (route) => route.fulfill({ status: 503, json: { message: 'refused by the test' } }));
	await openDataProtection(page);
	await expect(modelRules(page).getByText('규칙을 불러오지 못했습니다.', { exact: true })).toBeVisible({ timeout: 20000 });
	await expect(modelRules(page).getByRole('button', { name: '규칙 추가', exact: true })).toHaveCount(0);
	await expect(modelRules(page).getByRole('listitem')).toHaveCount(0);
	await expect(zeroDataRetention(page)).toBeEnabled();
});
