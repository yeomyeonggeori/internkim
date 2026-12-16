import { expect, test } from '@playwright/test';
import {
	companyTaskVocabulary,
	setCompanyTaskVocabulary,
	signInToTheTaskBoard,
	type CentralTaskVocabulary
} from './task-central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ locale: 'ko-KR' });

const addedBusiness = 'E2E 어휘 사업';
const addedType = 'E2E 어휘 종류';

let originalVocabulary: CentralTaskVocabulary = {};

test.beforeAll(async () => {
	originalVocabulary = await companyTaskVocabulary();
});

test.afterAll(async () => {
	await setCompanyTaskVocabulary(originalVocabulary);
});

test('a business and a type added in the definitions sheet are on the record', async ({ page }) => {
	await signInToTheTaskBoard(page);
	await page.getByRole('button', { name: '업무 설정' }).click();
	await page.getByRole('menuitem', { name: '정의 편집' }).click();
	const sheet = page.getByRole('dialog', { name: '정의 편집' });

	await sheet.getByRole('button', { name: '추가', exact: true }).first().click();
	await sheet.getByRole('textbox', { name: '사업', exact: true }).fill(addedBusiness);
	await sheet.getByRole('button', { name: '추가', exact: true }).first().click();
	await expect(sheet.getByRole('textbox', { name: addedBusiness, exact: true })).toBeVisible();

	await sheet.getByRole('button', { name: '추가', exact: true }).last().click();
	await sheet.getByRole('textbox', { name: '종류', exact: true }).fill(addedType);
	await sheet.getByRole('button', { name: '추가', exact: true }).last().click();
	await expect(sheet.getByRole('textbox', { name: addedType, exact: true })).toBeVisible();

	await expect
		.poll(async () => {
			const stored = await companyTaskVocabulary();
			return [
				stored.businesses?.some((business) => business.name === addedBusiness),
				stored.types?.some((type) => type.name === addedType)
			];
		})
		.toEqual([true, true]);
});
