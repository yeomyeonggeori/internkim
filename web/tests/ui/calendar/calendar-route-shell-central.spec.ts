import { expect, test, type Page } from '@playwright/test';
import {
	calendarEmbedPath,
	cleanupCalendarEvents,
	seedCalendarEvents,
	signInToCalendar
} from './calendar-central-test-utils';
import { cleanupLeave, member1ID, member2ID, seedLeave } from '../support/central-test-utils';
import { waitForHydration } from '../support/hydration';

async function routeCalendarHolidays(page: Page): Promise<void> {
	await page.route('**/api/calendar/holidays?**', async (route) => {
		await route.fulfill({ json: { holidays: [], degraded: false } });
	});
}

test.describe('calendar route shell', () => {
	test.use({ locale: 'ko-KR' });

	test('renders holidays without opening edit controls', async ({ page }) => {
		await page.route('**/api/calendar/holidays?**', async (route) => {
			await route.fulfill({
				json: {
					holidays: [
						{
							id: 'holiday-2026-06-15',
							title: '공휴일',
							date: '2026-06-15',
							source: 'holiday_api',
							countryCode: 'KR',
							readOnly: true,
							color: '#ef4444'
						}
					],
					degraded: false
				}
			});
		});
		await page.clock.setFixedTime(new Date('2026-06-15T12:00:00'));
		const [eventID] = await seedCalendarEvents([
			{ title: '휴일 옆 일정', startISO: '2026-06-15T09:00:00+09:00', endISO: '2026-06-15T10:00:00+09:00' }
		]);
		try {
			await signInToCalendar(page);
			await page.goto(calendarEmbedPath);

			const holiday = page.locator('[data-calendar-event-id="holiday-2026-06-15"]:visible').first();
			await expect(holiday).toBeVisible();
			await expect(holiday).toHaveAttribute('aria-disabled', 'true');
			await holiday.click({ button: 'right', force: true });
			await expect(page.getByText('일정 삭제')).toHaveCount(0);
		} finally {
			await cleanupCalendarEvents([eventID]);
		}
	});

	test('renders approved full-day and partial leave as read-only events', async ({ page }) => {
		await routeCalendarHolidays(page);
		await page.clock.setFixedTime(new Date('2026-06-15T12:00:00'));
		const leaveIDs = await seedLeave([
			{ memberID: member1ID, kind: 'annual', days: 1, status: 'approved', startISO: '2026-06-15T00:00:00+09:00', endISO: '2026-06-16T00:00:00+09:00' },
			{ memberID: member2ID, kind: 'annual', days: 0.5, status: 'approved', startISO: '2026-06-15T14:00:00+09:00', endISO: '2026-06-15T18:00:00+09:00' }
		]);
		try {
			await signInToCalendar(page);
			await page.goto(calendarEmbedPath);

			const fullDayLeave = page.locator('[data-calendar-event-id^="leave:"]', { hasText: '이샘플' }).first();
			const partialLeave = page.locator('[data-calendar-event-id^="leave:"]', { hasText: '김예시' }).first();
			await expect(fullDayLeave).toContainText('휴가');
			await expect(partialLeave).toContainText('반차');
			await expect(fullDayLeave).toHaveAttribute('aria-disabled', 'true');
			await partialLeave.click({ force: true });
			await expect(page.locator('.calendar-draft-popover')).toHaveCount(0);
		} finally {
			await cleanupLeave(leaveIDs);
		}
	});

	test('keeps calendar events visible and warns when holidays fail to load', async ({ page }) => {
		await page.route('**/api/calendar/holidays?**', async (route) => {
			await route.fulfill({ status: 503, contentType: 'text/plain', body: 'provider unavailable' });
		});
		await page.clock.setFixedTime(new Date('2026-06-15T12:00:00'));
		const [eventID] = await seedCalendarEvents([
			{ title: '공휴일 실패해도 보임', startISO: '2026-06-15T09:00:00+09:00', endISO: '2026-06-15T10:00:00+09:00' }
		]);
		try {
			await signInToCalendar(page);
			await page.goto(calendarEmbedPath);

			await expect(page.locator(`[data-calendar-event-id="${eventID}"]:visible`).first()).toBeVisible();
			await expect(page.getByRole('status')).toHaveText(
				'공휴일을 불러오지 못했습니다. 일반 일정은 계속 사용할 수 있습니다.'
			);
		} finally {
			await cleanupCalendarEvents([eventID]);
		}
	});

	test('says nothing about a subscription there is none of', async ({ page }) => {
		await routeCalendarHolidays(page);
		await page.route('**/api/v1/tools/calendar_subscription_get/invoke', async (route) => {
			await route.fulfill({ json: { tool: 'calendar_subscription_get', result: { registered: false } } });
		});
		await signInToCalendar(page);

		await openCalendarSettings(page);
		await expect(page.getByText('구독 URL 준비됨')).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Copy' })).toHaveCount(0);
	});

	test('makes a subscription address on request and revokes it', async ({ page }) => {
		await routeCalendarHolidays(page);
		await signInToCalendar(page);

		await openCalendarSettings(page);
		await page.getByRole('button', { name: '구독 URL 만들기' }).click();
		await expect(page.locator('code').filter({ hasText: '/calendar/feed/' })).toBeVisible();
		await expect(page.getByText('구독 URL 준비됨')).toBeVisible();

		await page.getByRole('button', { name: '구독 URL 폐기' }).click();
		await expect(page.locator('code').filter({ hasText: '/calendar/feed/' })).toHaveCount(0);
		await expect(page.getByRole('button', { name: '구독 URL 만들기' })).toBeVisible();
	});
});

async function openCalendarSettings(page: Page): Promise<void> {
	await waitForHydration(page);
	await page.getByRole('button', { name: '설정' }).click();
	await expect(page.getByRole('heading', { name: '설정' })).toBeVisible();
}
