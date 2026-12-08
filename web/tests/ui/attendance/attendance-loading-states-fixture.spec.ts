import { expect, test } from '@playwright/test';
import { AttendanceLoadingFixture } from './attendance-loading-fixture';

test.use({ locale: 'ko-KR' });

test('attendance error is terminal and retry can show content', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	const fixture = new AttendanceLoadingFixture();
	fixture.current.fail = true;
	await fixture.install(page);
	await page.goto('/example-co/attendance');
	await expect(page.getByRole('alert').filter({ hasText: '샘플 응답' })).toBeVisible();
	await expect(page.getByTestId('attendance-skeleton')).toHaveCount(0);
	fixture.current.fail = false;
	await page.getByRole('button', { name: '새로고침', exact: true }).last().click();
	await expect(page.getByTestId('attendance-team-card')).toHaveCount(6);
});
