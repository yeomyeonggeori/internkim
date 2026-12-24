import { expect, type Locator, type Page } from '@playwright/test';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { exampleCompanySlug } from '../support/central-test-utils';

export type SettingsTab = '근무' | '휴일' | '휴가';

export function settingsBlock(page: Page, title: string): Locator {
	return page.getByRole('region', { name: title, exact: true });
}

export function workModeChoice(page: Page, mode: string): Locator {
	return settingsBlock(page, '근무 방식').getByRole('radio', { name: mode, exact: true });
}

export async function openAttendanceSettings(page: Page): Promise<void> {
	await signInToTheCentralPlane(page, `/${exampleCompanySlug}/settings/attendance`);
	await waitForWorkSettings(page);
}

export async function waitForWorkSettings(page: Page): Promise<void> {
	await expect(settingsBlock(page, '근무 방식').getByRole('radio', { checked: true })).toBeEnabled({ timeout: 20_000 });
}

export async function openSettingsTab(page: Page, tab: SettingsTab): Promise<void> {
	await page.getByRole('tab', { name: tab, exact: true }).click();
}

export async function saveWorkSettings(page: Page): Promise<void> {
	await page.getByRole('button', { name: '변경사항 저장', exact: true }).click();
	await expect(page.getByText('근무 설정을 저장했습니다.')).toBeVisible({ timeout: 20_000 });
}
