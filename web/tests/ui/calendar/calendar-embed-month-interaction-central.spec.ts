import { expect, test, type Page } from '@playwright/test';
import {
	calendarEmbedPath,
	cleanupCalendarEvents,
	seedCalendarEvents,
	signInToCalendar
} from './calendar-central-test-utils';
import { waitForHydration } from '../support/hydration';

test.describe('embedded calendar month interactions', () => {
	test.use({ locale: 'ko-KR' });

	test('opens a month event popover after a single click', async ({ page }) => {
		const eventIDs = await seedCalendarEvents([
			{
				title: 'Single Click Month Event',
				startISO: '2026-06-09T09:00:00+09:00',
				endISO: '2026-06-09T10:00:00+09:00',
				isAllDay: false
			}
		]);
		const [eventID] = eventIDs;

		try {
			await openMonthView(page, '2026-06-09');
			await page.locator(`[data-calendar-event-id="${eventID}"]:visible`).first().click();

			await expect(page.locator('.calendar-draft-popover')).toBeVisible();
			await expect(page.getByLabel('제목')).toHaveValue('Single Click Month Event');
		} finally {
			await cleanupCalendarEvents(eventIDs);
		}
	});

	test('closes the event popover when clicking an empty date cell', async ({ page }) => {
		const eventIDs = await seedCalendarEvents([
			{
				title: 'Clear Selection Event',
				startISO: '2026-06-10T09:00:00+09:00',
				endISO: '2026-06-10T10:00:00+09:00',
				isAllDay: false
			}
		]);
		const [eventID] = eventIDs;

		try {
			await openMonthView(page, '2026-06-16');
			const eventChip = page.locator(`[data-calendar-event-id="${eventID}"]:visible`).first();
			await expect(eventChip).toBeVisible();
			await eventChip.click();
			await expect(page.locator('.calendar-draft-popover')).toBeVisible();

			await page.locator('[data-calendar-date="2026-06-12"]').click({ position: { x: 40, y: 44 } });
			await expect(page.locator('.calendar-draft-popover')).toHaveCount(0);
		} finally {
			await cleanupCalendarEvents(eventIDs);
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
	await waitForHydration(page);
}

