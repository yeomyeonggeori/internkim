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

test('keeps adjacent month events visible without flashing loading or jumping when scrolling across months', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	const fixture = new AttendanceLoadingFixture();
	await fixture.install(page);
	await page.addInitScript((key) => localStorage.setItem(key, 'month'), calendarViewStorageKey);

	const multiMonthEvents = [
		{ eventID: 'dec-meeting', title: '12월 정례 회의', startsAt: '2026-12-22T01:00:00.000Z', endsAt: '2026-12-22T02:00:00.000Z' },
		{ eventID: 'jan-meeting', title: '1월 킥오프', startsAt: '2027-01-05T01:00:00.000Z', endsAt: '2027-01-05T02:00:00.000Z' },
		{ eventID: 'feb-meeting', title: '2월 점검', startsAt: '2027-02-09T01:00:00.000Z', endsAt: '2027-02-09T02:00:00.000Z' }
	].map((event) => ({ ...event, note: '', location: '', isWholeDay: false, participants: [], updatedAt: '2026-12-09T00:00:00.000Z', source: 'event', readOnly: false }));

	let apiCalls = 0;
	await page.route('**/api/v1/tools/event_list/invoke', async (route) => {
		apiCalls += 1;
		const posted: { input: { startsAt?: string; endsAt?: string } } = route.request().postDataJSON();
		const from = posted.input.startsAt ? Date.parse(posted.input.startsAt) : -Infinity;
		const to = posted.input.endsAt ? Date.parse(posted.input.endsAt) : Infinity;
		const events = multiMonthEvents.filter((event) => Date.parse(event.endsAt) >= from && Date.parse(event.startsAt) < to);
		await route.fulfill({ json: { result: { count: events.length, events } } });
	});

	await page.goto('/example-co/calendar?date=2026-12-08');
	const grid = page.locator('.calendar-stage [role="grid"]');
	await expect(grid).toBeVisible();
	await expect(page.locator('.calendar-toolbar-title')).toHaveText(/2026년 12월/);
	await expect(page.locator('[data-calendar-event-id="dec-meeting"]')).toBeVisible();
	await expect(page.locator('[data-calendar-event-id="jan-meeting"]')).toBeVisible();

	const box = await grid.boundingBox();
	expect(box).not.toBeNull();
	await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);

	let previousScrollTop = await grid.evaluate((element) => element.scrollTop);
	for (let step = 0; step < 3; step += 1) {
		await page.mouse.wheel(0, 160);
		await page.waitForTimeout(180);
		const currentScrollTop = await grid.evaluate((element) => element.scrollTop);
		expect(currentScrollTop).toBeGreaterThanOrEqual(previousScrollTop);
		previousScrollTop = currentScrollTop;
		await expect(page.locator('[data-calendar-loading-status]')).toHaveCount(0);
	}

	await expect(page.locator('.calendar-toolbar-title')).toHaveText(/2027년 1월/);
	await expect(page.locator('[data-calendar-event-id="dec-meeting"]')).toBeAttached();
	await expect(page.locator('[data-calendar-event-id="jan-meeting"]')).toBeVisible();
	expect(apiCalls).toBeLessThanOrEqual(2);
});
