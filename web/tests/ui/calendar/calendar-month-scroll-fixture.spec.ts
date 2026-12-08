import { expect, test, type Locator, type Page } from '@playwright/test';
import { AttendanceLoadingFixture } from '../attendance/attendance-loading-fixture';
import { calendarViewStorageKey } from '../../../src/routes/calendar/calendar-storage-keys';

const pageCount = 4;
const monthsOnePageCanCross = 3;

test.use({ locale: 'ko-KR' });

async function openMonthView(page: Page): Promise<Locator> {
	await page.setViewportSize({ width: 1280, height: 900 });
	await new AttendanceLoadingFixture().install(page);
	await page.addInitScript((key) => localStorage.setItem(key, 'month'), calendarViewStorageKey);
	await page.goto('/example-co/calendar?date=2026-12-08');
	const grid = page.locator('.calendar-stage [role="grid"]');
	await expect(grid).toBeVisible();
	await expect(page.locator('.calendar-toolbar-title')).toHaveText(/2026년 12월/);
	return grid;
}

async function waitForScrollToSettle(grid: Locator): Promise<void> {
	await grid.evaluate(
		(element) =>
			new Promise<void>((resolve) => {
				let previousOffset = element.scrollTop;
				let stillFrames = 0;
				const watch = () => {
					stillFrames = element.scrollTop === previousOffset ? stillFrames + 1 : 0;
					previousOffset = element.scrollTop;
					if (stillFrames >= 10) resolve();
					else requestAnimationFrame(watch);
				};
				requestAnimationFrame(watch);
			})
	);
}

async function shownMonthIndex(page: Page): Promise<number> {
	const title = (await page.locator('.calendar-toolbar-title').textContent()) ?? '';
	const [, year = '0', month = '0'] = /(\d+)년 (\d+)월/.exec(title) ?? [];
	return Number(year) * 12 + Number(month) - 1;
}

async function monthsCrossedByEachPage(page: Page, grid: Locator, key: 'PageDown' | 'PageUp'): Promise<number[]> {
	await grid.focus();
	const crossed: number[] = [];
	for (let pressed = 0; pressed < pageCount; pressed += 1) {
		const before = await shownMonthIndex(page);
		await page.keyboard.press(key);
		await waitForScrollToSettle(grid);
		crossed.push(Math.abs((await shownMonthIndex(page)) - before));
	}
	return crossed;
}

for (const key of ['PageDown', 'PageUp'] as const) {
	test(`${key} through the month view moves one page at a time`, async ({ page }) => {
		const grid = await openMonthView(page);
		const crossed = await monthsCrossedByEachPage(page, grid, key);
		expect(crossed.every((months) => months <= monthsOnePageCanCross), `months crossed by each ${key}: ${crossed.join(', ')}`).toBe(true);
	});
}
