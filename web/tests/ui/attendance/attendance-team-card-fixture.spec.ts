import { expect, test } from '@playwright/test';
import { AttendanceLoadingFixture } from './attendance-loading-fixture';

test.use({ locale: 'ko-KR' });

async function openDashboard(page: import('@playwright/test').Page): Promise<void> {
	await new AttendanceLoadingFixture().install(page);
	await page.goto('/example-co/attendance');
	await expect(page.getByTestId('attendance-team-card')).toHaveCount(6);
}

test('a team card names who is in each state and opens that state', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await openDashboard(page);
	const card = page.getByTestId('attendance-team-card').first();
	await expect(card.getByText('내 팀')).toBeVisible();
	const done = card.getByTestId('attendance-team-status-done');
	await expect(done).toContainText('박예시2');
	await expect(card.getByTestId('attendance-team-status-working')).toContainText('이샘플1 외 4명');

	await done.click();
	await expect(page.getByTestId('team-employee-page')).toBeVisible();
});

test('a company tile opens the whole company in that state', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await openDashboard(page);
	await page.getByTestId('attendance-company-done').click();
	await expect(page.getByRole('heading', { name: '회사 전체' })).toBeVisible();
	const employees = page.getByTestId('team-employee-page');
	await expect(employees.locator('[data-testid^="team-employee-"]')).toHaveCount(8);
});
