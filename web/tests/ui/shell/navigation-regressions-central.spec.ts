import { exampleCompanySlug, member1ID, member2Email } from '../support/central-test-utils';
import { expect, test } from '@playwright/test';
import { signInToTheTaskBoard, seedTasks, removeTasks } from '../task/task-central-test-utils';
import { signInToCalendar, seedCalendarEvents, cleanupCalendarEvents } from '../calendar/calendar-central-test-utils';

test.use({ locale: 'ko-KR' });

test('calendar search changes dates both inside the calendar and from another route', async ({ page }) => {
	await page.clock.setFixedTime(new Date('2026-06-15T12:00:00+09:00'));
	await page.route('**/api/calendar/holidays?**', route => route.fulfill({ json: { holidays: [], degraded: false } }));
	const [eventID] = await seedCalendarEvents([{ title: '검색으로 이동하는 팔월', startISO: '2026-08-12T09:00:00+09:00', endISO: '2026-08-12T10:00:00+09:00' }]);
	try {
		await signInToCalendar(page);
		for (const fromTask of [false, true]) {
			if (fromTask) {
				await page.goto(`/${exampleCompanySlug}/task`);
				await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
			}
			await page.keyboard.press('/');
			await page.getByPlaceholder('검색').fill('검색으로 이동하는 팔월');
			await page.getByRole('option').filter({ hasText: '검색으로 이동하는 팔월' }).first().click();
			await expect(page.locator('.calendar-toolbar-title')).toContainText('8월');
			await expect(page.locator(`[data-calendar-event-id="${eventID}"]:visible`).first()).toBeVisible();
		}
	} finally { await cleanupCalendarEvents([eventID]); }
});

test('changing account scope removes the previous task editor draft', async ({ page, context }) => {
	const { openTaskCard, taskSheet } = await import('../task/task-central-test-utils');
	const [taskID] = await seedTasks([{ title: '이전 계정의 열린 draft', status: 'planned', participantIDs: [member1ID] }]);
	try {
		await signInToTheTaskBoard(page);
		await openTaskCard(page, taskID);
		await expect(taskSheet(page)).toBeVisible();
		const response = await page.request.post(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, { headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY ?? '' }, data: { email: member2Email, password: 'seed-password' } });
		expect(response.ok()).toBe(true);
		const session = await response.json();
		const storageKey = `sb-${new URL(process.env.SUPABASE_URL ?? '').hostname.split('.')[0]}-auth-token`;
		const otherTab = await context.newPage();
		await otherTab.goto(`/${exampleCompanySlug}/organization`);
		await otherTab.evaluate(({ storageKey, session }) => {
			localStorage.setItem(storageKey, JSON.stringify(session));
			const channel = new BroadcastChannel(storageKey);
			channel.postMessage({ event: 'SIGNED_IN', session });
			channel.close();
		}, { storageKey, session });
		await page.bringToFront();
		await page.evaluate(() => window.dispatchEvent(new Event('focus')));
		await expect(taskSheet(page)).toHaveCount(0);
		await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
	} finally { await removeTasks([taskID]); }
});
