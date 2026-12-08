import { expect, test, type Page } from '@playwright/test';
import {
	calendarEmbedPath,
	calendarEventRowsTitled,
	cleanupCalendarEvents,
	signInToCalendar
} from './calendar-central-test-utils';
import { dragBetweenCells } from './calendar-draft-popover-test-utils';
import { waitForHydration } from '../support/hydration';

test.describe('embedded calendar month for a viewer west of the company', () => {
	test.use({ locale: 'ko-KR', timezoneId: 'America/Los_Angeles' });

	test('stores the company day a Los Angeles viewer picked for a whole-day event', async ({ page }) => {
		const title = '서부에서 만든 종일 일정';
		try {
			await openMonthView(page, '2026-06-09');
			await waitForHydration(page);
			await dragBetweenCells(page, '2026-06-09', '2026-06-10');

			const popover = page.locator('.calendar-draft-popover');
			await expect(popover).toBeVisible();
			await expect(popover.getByLabel('종일')).toBeChecked();
			await popover.getByLabel('제목').fill(title);
			await popover.getByLabel('제목').press('Enter');

			await expect.poll(async () => (await calendarEventRowsTitled(title)).length).toBe(1);

			const [written] = await calendarEventRowsTitled(title);
			expect(written.is_whole_day).toBe(true);
			expect(Date.parse(written.starts_at)).toBe(Date.parse('2026-06-09T00:00:00+09:00'));
			expect(Date.parse(written.ends_at)).toBe(Date.parse('2026-06-11T00:00:00+09:00'));
		} finally {
			await cleanupCalendarEvents((await calendarEventRowsTitled(title)).map((row) => row.id));
		}
	});
});

async function openMonthView(page: Page, dateKey: string): Promise<void> {
	await page.clock.setFixedTime(new Date(`${dateKey}T12:00:00`));
	await signInToCalendar(page);
	await page.goto(`${calendarEmbedPath}?date=${dateKey}`);
	await page.evaluate(() => {
		window.localStorage.setItem('internkim.calendar.view', 'month');
	});
	await page.reload();
	await expect(page.locator('.calendar-stage')).toHaveClass(/calendar-stage-month/);
	await expect(page.locator(`[data-calendar-date="${dateKey}"]`)).toBeVisible();
}
