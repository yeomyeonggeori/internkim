import { expect, test } from '@playwright/test';
import { signInToAttendance } from './attendance-central-test-utils';

test.use({ locale: 'ko-KR' });

test('mobile navigation keeps own leave reachable and groups administrator views', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signInToAttendance(page);
	await page.getByRole('button', { name: '내 휴가', exact: true }).click();
	await expect(page.getByTestId('leave-history-view')).toBeVisible();
	await page.getByRole('button', { name: '관리', exact: true }).click();
	await page.getByRole('menuitem', { name: /휴가 승인/ }).click();
	await expect(page.getByTestId('leave-approval-view')).toBeVisible();
	await page.getByRole('button', { name: '관리', exact: true }).click();
	await page.getByRole('menuitem', { name: /휴가 관리/ }).click();
	await expect(page.getByTestId('leave-management-view')).toBeVisible();
});
