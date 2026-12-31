import { expect, test } from '@playwright/test';
import { signInToAttendance } from './attendance-central-test-utils';
import { signInToTheTaskBoard } from '../task/task-central-test-utils';
import { exampleCompanySlug } from '../support/central-test-utils';
import { swipeSideways } from '../messenger/swipe-sideways';
import { leaveFromFarDown, stepBack } from '../shell/back-one-step';

test.use({ locale: 'ko-KR' });

test('the default dashboard renders bounded team cards without all-company monthly history', async ({ page }) => {
	await signInToTheTaskBoard(page);
	const requested: string[] = [];
	const attendanceInputs: Record<string, unknown>[] = [];
	let teamAnswerBytes = 0;
	page.on('request', (request) => {
		if (request.url().includes('/api/v1/tools/')) requested.push(new URL(request.url()).pathname);
		if (request.url().endsWith('/attendance_list/invoke')) {
			attendanceInputs.push((request.postDataJSON() as { input: Record<string, unknown> }).input);
		}
	});
	page.on('response', async (response) => {
		if (response.url().endsWith('/attendance_team_dashboard_get/invoke') && response.status() === 200) {
			teamAnswerBytes = (await response.body()).byteLength;
		}
	});
	const began = Date.now();
	await page.goto(`/${exampleCompanySlug}/attendance`);
	await expect(page.getByTestId('attendance-team-dashboard')).toBeVisible();
	await expect(page.getByTestId('attendance-team-card')).toHaveCount(3);
	await expect(page.getByTestId('team-status-grid')).toHaveCount(0);
	expect(requested).toContain('/api/v1/tools/attendance_team_dashboard_get/invoke');
	expect(attendanceInputs.every((input) => input.scope !== 'all')).toBe(true);
	expect(teamAnswerBytes).toBeGreaterThan(0);
	expect(teamAnswerBytes).toBeLessThan(20_000);
	console.log(JSON.stringify({ teamCardsReadyMilliseconds: Date.now() - began, teamAnswerBytes }));
});

test('the own person month opens directly with one scoped history read',async({page})=>{
 const historyInputs:Record<string,unknown>[]=[];
 page.on('request',request=>{if(request.url().endsWith('/attendance_list/invoke'))historyInputs.push((request.postDataJSON() as {input:Record<string,unknown>}).input);});
 await signInToAttendance(page);
 const initialReads=historyInputs.length;
 expect(historyInputs.every(input=>input.scope!=='all'&&Array.isArray(input.personHints)&&input.personHints.length===1)).toBe(true);
 await page.getByTestId('attendance-own-strip').getByRole('button').first().click();
 await expect(page.getByTestId('team-status-grid')).toBeVisible();
 expect(historyInputs).toHaveLength(initialReads+1);
 expect(historyInputs.every(input=>input.scope!=='all'&&Array.isArray(input.personHints)&&input.personHints.length===1)).toBe(true);
 const before=historyInputs.length;
 await page.getByRole('dialog').getByRole('button',{name:'이전 달',exact:true}).click();
 await expect.poll(()=>historyInputs.length).toBe(before+1);
});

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
	const monthReads: Array<{ path: string; input: Record<string, unknown> }> = [];
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (path.endsWith('/attendance_list/invoke') || path.endsWith('/leave_list/invoke')) {
			monthReads.push({ path, input: (request.postDataJSON() as { input: Record<string, unknown> }).input });
		}
	});
	await employeePage.getByRole('button', { name: /이샘플/ }).click();
	await expect(page.getByTestId('team-status-grid')).toBeVisible();
	const attendanceReads = monthReads.filter((read) => read.path.endsWith('/attendance_list/invoke'));
	expect(attendanceReads).toHaveLength(1);
	expect(attendanceReads[0].input.personHints).toHaveLength(1);
	expect(attendanceReads[0].input.scope).toBeUndefined();
	const leaveReads = monthReads.filter((read) => read.path.endsWith('/leave_list/invoke'));
	expect(leaveReads).toHaveLength(1);
	expect(leaveReads[0].input.personHints).toEqual(attendanceReads[0].input.personHints);
});

test('a day opened from a person month covers that month and steps back to it', async ({ page }) => {
	await signInToAttendance(page);
	await page.getByTestId('attendance-own-strip').getByRole('button').first().click();
	const month = page.getByTestId('team-status-grid');
	await expect(month).toBeVisible();
	const personSheet = page.locator('[data-slot="sheet-content"]').filter({ has: month });
	const day = page.locator('[data-testid^="team-status-cell-"]').first();
	const detail = page.getByTestId('team-status-day-detail-dialog');
	await day.click();
	await expect(detail).toBeVisible();
	await expect.poll(async () => {
		const [detailBox, personBox] = await Promise.all([detail.boundingBox(), personSheet.boundingBox()]);
		return detailBox !== null && detailBox.x === personBox?.x && detailBox.width === personBox.width;
	}).toBe(true);
	await detail.getByRole('button', { name: /^뒤로: / }).click();
	await expect(detail).toHaveCount(0);
	await expect(month).toBeVisible();
	await day.click();
	await expect(detail).toBeVisible();
	await page.mouse.click(10, 500);
	await expect(detail).toHaveCount(0);
	await expect(month).toBeVisible();
	await page.mouse.click(10, 500);
	await expect(month).toHaveCount(0);
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('from a team the one back button and the swipe both return to its place among the team cards', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 560 });
		await signInToAttendance(page);
		const attendanceURL = page.url();
		const developmentTeam = page.getByTestId('attendance-team-card').filter({ hasText: '개발팀' }).getByRole('button', { name: /모두 보기/ });

		const place = await leaveFromFarDown(page, developmentTeam);
		await expect(page.getByTestId('team-employee-page')).toBeVisible();
		await expect(page.getByRole('button', { name: '팀 목록' })).toHaveCount(0);
		await stepBack(page).click();
		await place.expectToBeBack();

		const nextPlace = await leaveFromFarDown(page, developmentTeam);
		await expect(page.getByTestId('team-employee-page')).toBeVisible();
		await swipeSideways(page.locator('[data-app-shell-scroll]'), 16, 300);
		await nextPlace.expectToBeBack();
		expect(page.url()).toBe(attendanceURL);
	});

	test('a day opened from a person month covers the whole month sheet', async ({ page }) => {
		await signInToAttendance(page);
		await page.getByTestId('attendance-own-strip').getByRole('button').first().click();
		const month = page.getByTestId('team-status-grid');
		await expect(month).toBeVisible();
		const personSheet = page.locator('[data-slot="sheet-content"]').filter({ has: month });
		const detail = page.getByTestId('team-status-day-detail-sheet');
		await page.locator('[data-testid^="team-status-cell-"]').first().click();
		await expect(detail).toBeVisible();
		const personBox = await personSheet.boundingBox();
		await expect
			.poll(async () => { const box = await detail.boundingBox(); return [box?.x, box?.y, box?.width, box?.height]; })
			.toEqual([personBox?.x, personBox?.y, personBox?.width, personBox?.height]);
	});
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
