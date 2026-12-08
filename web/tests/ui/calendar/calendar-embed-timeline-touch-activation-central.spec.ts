import { expect, test, type Locator, type Page } from '@playwright/test';
import { cleanupCalendarEvents, seedCalendarEvents, signInToCalendar } from './calendar-central-test-utils';
import { openCalendarEmbed } from './calendar-embed-interaction-helpers';

test.use({ browserName: 'webkit' });

async function routeCalendarHolidays(page: Page): Promise<void> {
	await page.route('**/api/calendar/holidays?**', async (route) => {
		await route.fulfill({ json: { holidays: [], degraded: false } });
	});
}

function touchActivationEvent(page: Page, eventID: string): Locator {
	return page.locator(`[data-calendar-event-id="${eventID}"]`);
}

test.describe('embedded calendar touch event activation', () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, locale: 'ko-KR' });

	test.beforeEach(async ({ page }) => {
		await routeCalendarHolidays(page);
	});

	test('opens the draft popover after a single tap', async ({ page }) => {
		const [eventID] = await seedCalendarEvents([
			{ title: 'Touch Activation Event', startISO: '2026-06-08T09:00:00+09:00', endISO: '2026-06-08T10:00:00+09:00' }
		]);
		try {
			await signInToCalendar(page);
			await openCalendarEmbed(page, '일');

			const eventBlock = touchActivationEvent(page, eventID);
			await expect(eventBlock).toBeVisible();
			await eventBlock.tap();
			await expect(eventBlock).toHaveAttribute('data-selected', '');
			await expect(page.locator('.calendar-draft-popover')).toBeVisible();
		} finally {
			await cleanupCalendarEvents([eventID]);
		}
	});
});
