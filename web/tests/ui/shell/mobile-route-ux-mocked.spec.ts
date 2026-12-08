import { expect, test } from '@playwright/test';
import { mockBuzzDisabled } from '../messenger/buzz-test-routes';
import { routeCalendarShellAPI } from '../calendar/calendar-route-shell-test-utils';

test.beforeEach(async ({ page }) => {
	await mockBuzzDisabled(page);
	await page.route('**/admin/api/locale', route => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/persona/api/user', route => route.fulfill({ json: { schemaVersion: 1, callMe: '이샘플', morningBriefing: { enabled: true, time: '09:00' } } }));
});

test('calendar tools and settings open from the compact mobile toolbar', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await routeCalendarShellAPI(page);
	await page.route('**/api/v1/tools/event_list/invoke', route => route.fulfill({ json: { result: { events: [] } } }));
	await page.route('**/api/v1/tools/company_settings_get/invoke', route => route.fulfill({ json: { result: { timeZone: 'Asia/Seoul' } } }));
	await page.goto('/calendar/');
	await expect(page.locator('.calendar-stage')).toBeVisible();
	const toolbar = page.locator('.calendar-toolbar');
	await expect(toolbar.getByRole('tablist')).toBeHidden();
	await expect(toolbar.getByRole('combobox', { name: '참여자 선택', exact: true })).toBeHidden();
	await toolbar.getByRole('button', { name: '월 일정 도구', exact: true }).click();
	await expect(page.getByRole('tab', { name: '주', exact: true })).toBeVisible();
	const participant = page.getByRole('combobox', { name: '참여자 선택', exact: true });
	await expect(participant).toBeVisible();
	await participant.click();
	await expect(page.getByRole('combobox').last()).toBeVisible();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: '설정', exact: true }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
});

test("files open a preview from the person's workspace on a phone", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/files/');
	const item = page.getByRole('button', { name: /주간-회고.md/ });
	await expect(item).toBeVisible();
	await item.click();
	await expect(page.getByRole('dialog')).toBeVisible();
});
