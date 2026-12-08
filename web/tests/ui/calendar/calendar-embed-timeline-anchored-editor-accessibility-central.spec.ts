import { expect, test, type Page } from '@playwright/test';
import { calendarEmbedPath, cleanupCalendarEvents, seedCalendarEvents, signInToCalendar } from './calendar-central-test-utils';
import {
	accessibleEventActivator,
	prepareAccessibleParticipantSuggestions
} from './calendar-embed-timeline-editor-accessibility-helpers';

test.describe('desktop anchored calendar event editor accessibility', () => {
	test.use({ locale: 'ko-KR' });

	let eventID = '';

	test.beforeEach(async ({ page }) => {
		await page.clock.setFixedTime(new Date('2026-06-08T12:00:00'));
		await routeCalendarHolidays(page);
		[eventID] = await seedCalendarEvents([
			{ title: 'Accessible Editor Event', startISO: '2026-06-08T09:00:00+09:00', endISO: '2026-06-08T10:00:00+09:00' }
		]);
		await openDesktopDayView(page);
	});

	test.afterEach(async () => {
		await cleanupCalendarEvents([eventID]);
	});

	test('opens a localized named edit dialog with Enter', async ({ page }) => {
		const eventActivator = accessibleEventActivator(page, eventID);
		await eventActivator.focus();

		await page.keyboard.press('Enter');

		const popover = page.locator('.calendar-draft-popover');
		await expect(popover).toBeVisible();
		await expect(popover).toHaveAttribute('aria-label', '일정 편집');
	});

	test('closes desktop participant suggestions before closing the editor with Escape', async ({ page }) => {
		await prepareAccessibleParticipantSuggestions(page);
		const eventActivator = accessibleEventActivator(page, eventID);
		await eventActivator.focus();
		await page.keyboard.press('Enter');
		const popover = page.locator('.calendar-draft-popover');
		const participantCombobox = popover.getByRole('combobox', { name: '참여자' });
		await participantCombobox.click();
		await expect(participantCombobox).toHaveAttribute('aria-expanded', 'true');

		await page.keyboard.press('Escape');

		await expect(popover).toBeVisible();
		await expect(participantCombobox).toHaveAttribute('aria-expanded', 'false');
		await page.keyboard.press('Escape');
		await expect(popover).toHaveCount(0);
	});

	test('saves an edit made through the keyboard-opened editor', async ({ page }) => {
		const updatedEvents = await routeEventUpdateInvoke(page);
		const eventActivator = accessibleEventActivator(page, eventID);
		await eventActivator.focus();
		await page.keyboard.press('Enter');
		const popover = page.locator('.calendar-draft-popover');
		await popover.getByLabel('제목').fill('Accessible Editor Event Updated');

		await popover.getByLabel('제목').press('Enter');

		await expect(popover).toHaveCount(0);
		await expect.poll(() => updatedEvents.length).toBe(1);
		expect(updatedEvents[0]?.title).toBe('Accessible Editor Event Updated');
	});
});

async function routeCalendarHolidays(page: Page): Promise<void> {
	await page.route('**/api/calendar/holidays?**', async (route) => {
		await route.fulfill({ json: { holidays: [], degraded: false } });
	});
}

async function openDesktopDayView(page: Page): Promise<void> {
	await page.setViewportSize({ width: 1280, height: 900 });
	await signInToCalendar(page);
	await page.goto(`${calendarEmbedPath}?date=2026-06-08`);
	await page.evaluate(() => window.localStorage.setItem('internkim.calendar.view', 'day'));
	await page.reload();
	await expect(page.locator('.calendar-stage')).toHaveClass(/calendar-stage-day/);
}

async function routeEventUpdateInvoke(page: Page): Promise<{ eventID: string; title: string }[]> {
	const updated: { eventID: string; title: string }[] = [];
	await page.route('**/api/v1/tools/event_update/invoke', async (route) => {
		const payload = route.request().postDataJSON() as { input: { eventHint: string; title: string } };
		updated.push({ eventID: payload.input.eventHint, title: payload.input.title });
		await route.fulfill({
			json: {
				result: {
					eventID: payload.input.eventHint,
					title: payload.input.title,
					note: '',
					location: '',
					startsAt: '2026-06-08T09:00:00.000Z',
					endsAt: '2026-06-08T10:00:00.000Z',
					isWholeDay: false,
					participants: [],
					updatedAt: '2026-06-08T00:00:00.000Z'
				}
			}
		});
	});
	return updated;
}
