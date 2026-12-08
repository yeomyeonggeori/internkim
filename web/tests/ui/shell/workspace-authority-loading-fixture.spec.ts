import { expect, test, type Page } from '@playwright/test';
import { AttendanceLoadingFixture } from '../attendance/attendance-loading-fixture';

async function returnToApp(page: Page): Promise<void> {
	await page.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
}

test.use({ locale: 'ko-KR' });

test('logout during a pending refresh cannot restore the previous workspace', async ({ page }) => {
	const fixture = new AttendanceLoadingFixture();
	await fixture.install(page);
	await page.goto('/example-co/calendar?date=2026-10-06');
	await expect(page.getByText('제품 점검', { exact: true }).first()).toBeVisible();
	fixture.calendar.block();
	const reads = fixture.calendar.reads;
	await page.getByRole('button', { name: '새로고침', exact: true }).first().click();
	await expect.poll(() => fixture.calendar.reads).toBeGreaterThan(reads);
	await page.evaluate(() => localStorage.removeItem('sb-127-auth-token'));
	await returnToApp(page);
	await expect(page.locator('.calendar-stage')).toHaveCount(0);
	fixture.calendar.release();
	await expect(page.getByText('제품 점검', { exact: true })).toHaveCount(0);
	await expect(page.getByLabel('이메일', { exact: true })).toBeVisible();
});
