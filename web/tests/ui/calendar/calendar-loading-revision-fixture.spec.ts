import { expect, test, type Page } from '@playwright/test';
import { AttendanceLoadingFixture, LoadingResponseGate, loadingFixtureTime } from '../attendance/attendance-loading-fixture';
import { calendarViewStorageKey } from '../../../src/routes/calendar/calendar-storage-keys';
import { desktopWidth } from '../support/screen-widths';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

async function prepare(page: Page, view: string, empty = false) {
	const fixture = new AttendanceLoadingFixture();
	await fixture.install(page);
	await page.addInitScript(({ key, view }) => localStorage.setItem(key, view), { key: calendarViewStorageKey, view });
	const response = { gate: new LoadingResponseGate(), empty, status: 200 };
	await page.route('**/api/v1/tools/event_list/invoke', async route => {
		await response.gate.wait();
		if (response.status !== 200) {
			await route.fulfill({ status: response.status, json: { error: response.status === 403 ? '일정 조회 권한이 없습니다' : '일정을 불러오지 못했습니다' } });
			return;
		}
		const events = response.empty ? [] : [{ eventID: 'sample-calendar-revision-event', title: '제품 점검', startsAt: '2026-10-06T01:00:00.000Z', endsAt: '2026-10-06T02:00:00.000Z', isWholeDay: false, isOpenToCompany: true, participants: [], updatedAt: loadingFixtureTime, source: 'event', readOnly: false }];
		await route.fulfill({ json: { result: { count: events.length, events } } });
	});
	return response;
}

test('calendar settled empty month preserves the editable grid', async ({ page }) => {
	await page.setViewportSize({ width: desktopWidth, height: 900 });
	await prepare(page, 'month', true);
	await page.goto('/example-co/calendar?date=2026-10-06');
	await expect(page.locator('.calendar-stage')).toHaveAttribute('aria-busy', 'false');
	await expect(page.locator('[data-calendar-date]').first()).toBeAttached();
	await expect(page.locator('[data-calendar-event-id]')).toHaveCount(0);
});

test('calendar empty participant filter has a reset and search-empty', async ({ page }) => {
	await page.setViewportSize({ width: desktopWidth, height: 900 });
	await prepare(page, 'month');
	await page.goto('/example-co/calendar?date=2026-10-06');
	await expect(page.getByRole('button', { name: /제품 점검/ }).first()).toBeVisible();
	await page.getByRole('combobox', { name: '참여자 선택', exact: true }).click();
	await page.getByRole('combobox').last().fill('존재하지않는참여자');
	await expect(page.getByText('결과가 없습니다', { exact: true })).toBeVisible();
	await expect(page.locator('[data-slot="command-empty"] [data-slot="empty"]')).toBeVisible();
	await page.getByRole('combobox').last().fill('박예시2');
	await page.getByRole('option', { name: /박예시2/ }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: /제품 점검/ })).toHaveCount(0);
	await expect(page.getByTestId('calendar-filter-empty')).toBeVisible();
	await page.getByRole('button', { name: '필터 해제', exact: true }).click();
	await expect(page.getByRole('button', { name: /제품 점검/ }).first()).toBeVisible();
});

test('calendar refresh and permission failures are never presented as empty', async ({ page }) => {
	await page.setViewportSize({ width: desktopWidth, height: 900 });
	const response = await prepare(page, 'day');
	await page.goto('/example-co/calendar?date=2026-10-06');
	await expect(page.getByRole('button', { name: /제품 점검/ }).first()).toBeVisible();
	response.gate.block();
	await page.getByRole('button', { name: '새로고침', exact: true }).first().click();
	await expect.poll(() => response.gate.reads).toBeGreaterThan(1);
	await expect(page.getByRole('button', { name: /제품 점검/ }).first()).toBeVisible();
	response.status = 503;
	response.gate.release();
	await expect(page.locator('.calendar-load-warning')).toBeVisible();
	await expect(page.getByRole('button', { name: /제품 점검/ }).first()).toBeVisible();
	await expect(page.locator('.calendar-stage [data-slot="empty"]:visible')).toHaveCount(0);
	response.status = 403;
	await page.getByRole('button', { name: '새로고침', exact: true }).first().click();
	await expect(page.getByText('일정 조회 권한이 없습니다', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: /제품 점검/ })).toHaveCount(0);
	await expect(page.locator('.calendar-stage [data-slot="empty"]:visible')).toHaveCount(0);
	await expect(page.locator('[data-calendar-loading-status]')).toHaveCount(0);
});
