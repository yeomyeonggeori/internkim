import { expect, test, type Locator, type Page } from '@playwright/test';
import {
	openAttendanceSettings,
	openSettingsTab,
	saveWorkSettings,
	settingsBlock,
	waitForWorkSettings,
	workModeChoice
} from './attendance-settings-test-utils';
import { pickDate } from './date-picker-test-utils';
import { centralPlaneAdminClient, exampleCompanyID, exampleCompanySlug } from '../support/central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ locale: 'ko-KR' });

const customLeaveTypeName = 'E2E 중앙 휴가';
const companyHolidayName = 'E2E 창립기념일';
const settingsWrites = /^(attendance_(work|leave)_policy_set|company_holiday_(add|update|delete))$/;

let rulesBeforeTheSpec: Record<string, unknown> = {};

test.beforeAll(async () => {
	rulesBeforeTheSpec = await companyRules();
});

test.afterAll(async () => {
	const restored = await centralPlaneAdminClient().from('company').update({ rules: rulesBeforeTheSpec }).eq('id', exampleCompanyID);
	if (restored.error) throw new Error(restored.error.message);
});

async function companyRules(): Promise<Record<string, unknown>> {
	const company = await centralPlaneAdminClient().from('company').select('rules').eq('id', exampleCompanyID).single();
	if (company.error) throw new Error(company.error.message);
	return company.data.rules;
}

function recordSettingsWrites(page: Page): string[] {
	const written: string[] = [];
	page.on('request', (request) => {
		const tool = new URL(request.url()).pathname.split('/').at(-2) ?? '';
		if (settingsWrites.test(tool)) written.push(tool);
	});
	return written;
}

async function openLeaveTypes(page: Page): Promise<Locator> {
	await openSettingsTab(page, '휴가');
	const leaveTypes = settingsBlock(page, '휴가 종류');
	await expect(leaveTypes.getByRole('button', { name: '연차 편집', exact: true })).toBeEnabled({ timeout: 20_000 });
	return leaveTypes;
}

async function editCustomLeaveType(page: Page, leaveTypes: Locator): Promise<Locator> {
	await leaveTypes.getByRole('button', { name: `${customLeaveTypeName} 편집`, exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '휴가 종류 편집', exact: true });
	await expect(dialog.getByLabel('이름', { exact: true })).toHaveValue(customLeaveTypeName);
	return dialog;
}

function customLeaveTypeRow(leaveTypes: Locator): Locator {
	return leaveTypes.getByRole('listitem').filter({ hasText: customLeaveTypeName });
}

test('what is typed on the work tab is still there after the other tabs were opened, and nothing was saved', async ({ page }) => {
	await openAttendanceSettings(page);
	const rulesBeforeTyping = await companyRules();
	const written = recordSettingsWrites(page);
	const weeklyTarget = settingsBlock(page, '근무 시간').getByLabel('주 기준 근무시간', { exact: true });
	const nightStart = settingsBlock(page, '공통 기준').getByLabel('야간근무 시간대 시작', { exact: true });

	await workModeChoice(page, '유연 근무제').click();
	await weeklyTarget.fill('35');
	await nightStart.fill('21:30');

	await openSettingsTab(page, '휴일');
	await expect(settingsBlock(page, '회사 지정 휴일')).toBeVisible();
	await expect(settingsBlock(page, '근무 방식')).toHaveCount(0);
	await openSettingsTab(page, '휴가');
	await expect(settingsBlock(page, '휴가 운영 방식')).toBeVisible();
	await expect(settingsBlock(page, '휴가 종류')).toBeVisible();
	await openSettingsTab(page, '근무');

	await expect(workModeChoice(page, '유연 근무제')).toBeChecked();
	await expect(weeklyTarget).toHaveValue('35');
	await expect(nightStart).toHaveValue('21:30');
	await expect(page.getByRole('button', { name: '변경사항 저장', exact: true })).toBeEnabled();
	expect(written).toEqual([]);
	expect(await companyRules()).toEqual(rulesBeforeTyping);
});

test('an administrator changes the work mode and it survives a reload', async ({ page }) => {
	await openAttendanceSettings(page);
	await workModeChoice(page, '자율 근무제').click();
	await expect(settingsBlock(page, '근무 시간').getByText('직원에게 기준선 없이 실제 근무시간과 야간근무만 보여줍니다.')).toBeVisible();
	await saveWorkSettings(page);

	await page.reload();
	await waitForWorkSettings(page);
	await expect(workModeChoice(page, '자율 근무제')).toBeChecked();
});

test('a leave type an administrator adds is offered on the leave request form', async ({ page }) => {
	await openAttendanceSettings(page);
	const leaveTypes = await openLeaveTypes(page);
	await leaveTypes.getByRole('button', { name: '휴가 종류 추가', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '휴가 종류 추가', exact: true });
	await dialog.getByLabel('이름', { exact: true }).fill(customLeaveTypeName);
	await dialog.getByRole('button', { name: '반차', exact: true }).click();
	await dialog.getByLabel('사용 최대 한도', { exact: true }).fill('12.3');
	await dialog.getByRole('button', { name: '저장', exact: true }).click();
	await expect(page.getByText('휴가 설정을 저장했습니다.')).toBeVisible({ timeout: 20_000 });
	await expect(dialog).toHaveCount(0);
	await expect(customLeaveTypeRow(leaveTypes)).toContainText('무급 · 종일, 반차 · 차감 없음');

	await page.goto(`/${exampleCompanySlug}/attendance`);
	await page.getByTestId('leave-history-navigation').click();
	await page.getByRole('button', { name: '휴가 신청', exact: true }).click();
	await page.getByTestId('leave-request-type-trigger').click();
	await expect(page.getByRole('option', { name: customLeaveTypeName })).toBeVisible({ timeout: 20_000 });
});

test('a leave type taken out of use waits below the others and can be put back', async ({ page }) => {
	await openAttendanceSettings(page);
	const leaveTypes = await openLeaveTypes(page);
	const notInUse = leaveTypes.getByRole('button', { name: '사용 중지한 휴가 종류 1개', exact: true });

	const dialog = await editCustomLeaveType(page, leaveTypes);
	await expect(dialog.getByLabel('사용 최대 한도', { exact: true })).toHaveValue('12.3');
	await dialog.getByRole('switch', { name: '사용 중', exact: true }).click();
	await dialog.getByRole('button', { name: '저장', exact: true }).click();
	await expect(notInUse).toBeVisible({ timeout: 20_000 });
	await expect(dialog).toHaveCount(0);
	await expect(customLeaveTypeRow(leaveTypes)).toHaveCount(0);

	await notInUse.click();
	await editCustomLeaveType(page, leaveTypes);
	await dialog.getByRole('switch', { name: '사용 중', exact: true }).click();
	await dialog.getByRole('button', { name: '저장', exact: true }).click();
	await expect(notInUse).toHaveCount(0, { timeout: 20_000 });
	await expect(customLeaveTypeRow(leaveTypes)).toBeVisible();
});

test('a leave type nobody has taken leave under disappears when it is removed', async ({ page }) => {
	await openAttendanceSettings(page);
	const dialog = await editCustomLeaveType(page, await openLeaveTypes(page));
	await dialog.getByRole('button', { name: '삭제', exact: true }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: '삭제', exact: true }).click();
	await expect(page.getByText('휴가 종류를 삭제했습니다.')).toBeVisible({ timeout: 20_000 });

	await page.reload();
	await waitForWorkSettings(page);
	const leaveTypes = await openLeaveTypes(page);
	await expect(customLeaveTypeRow(leaveTypes)).toHaveCount(0);
	await expect(leaveTypes.getByRole('button', { name: /^사용 중지한 휴가 종류/ })).toHaveCount(0);
});

test('a company holiday an administrator adds survives a reload', async ({ page }) => {
	await openAttendanceSettings(page);
	await openSettingsTab(page, '휴일');
	const holidays = settingsBlock(page, '회사 지정 휴일');
	await holidays.getByRole('button', { name: '휴일 추가', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '회사 휴일 추가', exact: true });
	await dialog.getByLabel('휴일명', { exact: true }).fill(companyHolidayName);
	await pickDate(page, dialog.getByLabel('날짜', { exact: true }), '2026-07-17');
	await dialog.getByRole('button', { name: '저장', exact: true }).click();
	await expect(page.getByText('회사 휴일을 저장했습니다.')).toBeVisible({ timeout: 20_000 });
	await expect(dialog).toHaveCount(0);

	await page.reload();
	await waitForWorkSettings(page);
	await openSettingsTab(page, '휴일');
	await expect(holidays.getByRole('listitem').filter({ hasText: companyHolidayName })).toContainText('2026. 7. 17. · 1회');
});

test('managing leave days without annual leave in use says what to turn on, and saves nothing', async ({ page }) => {
	await openAttendanceSettings(page);
	const leaveTypes = await openLeaveTypes(page);
	const operation = settingsBlock(page, '휴가 운영 방식');
	const save = operation.getByRole('button', { name: '운영 방식 저장', exact: true });
	await operation.getByRole('radio', { name: '휴가 자유 사용', exact: true }).click();
	await save.click();
	await expect(page.getByText('휴가 설정을 저장했습니다.')).toBeVisible({ timeout: 20_000 });
	await leaveTypes.getByRole('button', { name: '연차 편집', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '휴가 종류 편집', exact: true });
	await dialog.getByRole('switch', { name: '사용 중', exact: true }).click();
	await dialog.getByRole('button', { name: '저장', exact: true }).click();
	await expect(dialog).toHaveCount(0, { timeout: 20_000 });

	const written = recordSettingsWrites(page);
	await operation.getByRole('radio', { name: '휴가 일수 관리', exact: true }).click();
	await save.click();

	await expect(operation.getByText('먼저 휴가 종류에서 연차를 사용 중으로 켜고', { exact: false })).toBeVisible();
	expect(written).toEqual([]);
});
