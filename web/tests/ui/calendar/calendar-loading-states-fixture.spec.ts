import { expect, test } from '@playwright/test';
import { AttendanceLoadingFixture } from '../attendance/attendance-loading-fixture';
import { calendarViewStorageKey } from '../../../src/routes/calendar/calendar-storage-keys';
import { desktopWidth } from '../support/screen-widths';

test.use({ locale: 'ko-KR' });

test('calendar month pending and loaded', async ({ page }) => {
	await page.setViewportSize({ width: desktopWidth, height: 900 });
	const fixture = new AttendanceLoadingFixture();
	fixture.calendar.block();
	await fixture.install(page);
	await page.addInitScript(({ key, view }) => localStorage.setItem(key, view), { key: calendarViewStorageKey, view: 'month' });
	await page.goto('/example-co/calendar?date=2026-10-06');
	await expect(page.locator('.calendar-stage')).toBeVisible();
	await expect.poll(() => fixture.calendar.reads).toBeGreaterThan(0);
	await expect(page.locator('.calendar-stage')).toHaveAttribute('aria-busy', 'true');
	await expect(page.locator('[data-calendar-loading-status]')).toBeVisible();
	await expect(page.locator('[data-calendar-loading-cell]')).toHaveCount(0);
	fixture.calendar.release();
	await expect(page.locator('.calendar-stage').getByRole('button', { name: /제품 점검/ }).first()).toBeVisible();
	await expect(page.locator('[data-calendar-loading-cell]')).toHaveCount(0);
	await expect(page.locator('[data-calendar-loading-status]')).toHaveCount(0);
});
