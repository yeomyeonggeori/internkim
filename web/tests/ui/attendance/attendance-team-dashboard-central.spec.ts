import { expect, test } from '@playwright/test';
import { signInToAttendance } from './attendance-central-test-utils';

test.use({ locale: 'ko-KR' });

test('a team opens a server-paged employee list with search and on-demand monthly detail', async ({ page }) => {
	await signInToAttendance(page);
	const development = page.getByTestId('attendance-team-card').filter({ hasText: '개발팀' });
	await expect(development).toBeVisible();
	await development.getByRole('button', { name: /모두 보기/ }).click();
	const employeePage = page.getByTestId('team-employee-page');
	await expect(employeePage).toBeVisible();
	await expect(employeePage.getByText('이샘플')).toBeVisible();
	expect(await employeePage.getByRole('button',{name:/이샘플/}).count()).toBe(1);

	await page.getByRole('textbox', { name: '이름 또는 이메일 검색' }).fill('없는구성원');
	await expect(employeePage.getByText('검색 조건에 맞는 구성원이 없습니다.')).toBeVisible();
	await page.getByRole('textbox', { name: '이름 또는 이메일 검색' }).fill('이샘플');
	await expect(employeePage.getByText('이샘플')).toBeVisible();
	await employeePage.getByRole('button', { name: /이샘플/ }).click();
	await expect(page.getByTestId('team-status-grid')).toBeVisible();
});

test('going back from a team employee list returns to the team cards on the same page', async ({ page }) => {
	await signInToAttendance(page);
	const attendanceURL = page.url();
	await page.getByTestId('attendance-team-card').filter({ hasText: '개발팀' }).getByRole('button', { name: /모두 보기/ }).click();
	await expect(page.getByTestId('team-employee-page')).toBeVisible();

	await page.goBack();
	await expect(page.getByTestId('team-employee-page')).toHaveCount(0);
	await expect(page.getByTestId('attendance-team-card')).toHaveCount(3);
	expect(page.url()).toBe(attendanceURL);

	await page.getByTestId('attendance-team-card').filter({ hasText: '개발팀' }).getByRole('button', { name: /모두 보기/ }).click();
	await expect(page.getByTestId('team-employee-page')).toBeVisible();
	await page.getByRole('button', { name: '팀 목록' }).click();
	await expect(page.getByTestId('attendance-team-card')).toHaveCount(3);
	expect(page.url()).toBe(attendanceURL);
});

test('the header breadcrumb names the open team and returns to the team cards', async ({ page }) => {
	await signInToAttendance(page);
	const crumbs = page.locator('.internkim-app-crumbs');
	await page.getByTestId('attendance-team-card').filter({ hasText: '개발팀' }).getByRole('button', { name: /모두 보기/ }).click();
	await expect(page.getByTestId('team-employee-page')).toBeVisible();
	await expect(crumbs).toContainText('개발팀');

	await crumbs.getByRole('link', { name: '근태' }).click();
	await expect(page.getByTestId('attendance-team-card')).toHaveCount(3);
	await expect(crumbs).not.toContainText('개발팀');
});
