import { expect, test, type Page } from '@playwright/test';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { waitForHydration } from '../support/hydration';
import { member1ID, member3ID, exampleCompanySlug, member1Email, member3Email } from '../support/central-test-utils';
import { openTaskFilters, seedTasks, removeTasks, taskRowOf, weekEndInstant, weekStartInstant } from '../task/task-central-test-utils';
import { seedAttendanceEvents, cleanupAttendanceEvents, seoulInstant, seoulMonthToday, monthBefore, dayOfMonth } from '../attendance/attendance-central-test-utils';
import { readFileSync } from 'node:fs';
import type { DataRoomCategory, TemplateCircle } from '../../../src/lib/data-room/model';
import { everyLayoutBand, largeBreakpointWidth, narrowestWidth, smallBreakpointWidth } from '../support/screen-widths';
const dataRoomTemplate: { categories: DataRoomCategory[]; circles: TemplateCircle[] } = JSON.parse(readFileSync(new URL('../../../src/lib/data-room/template.json', import.meta.url), 'utf8'));
const dataRoomAnswer = {
	categories: dataRoomTemplate.categories.map(({ code, slug, name, nameKO, parent, description }) => ({ code, slug, name, nameKO, parent, description })),
	fields: [],
	publicDocumentIDs: [],
	canManage: true
};

test.describe.configure({ mode: 'serial', timeout: 150_000 });
test.use({ locale: 'ko-KR' });
const title = 'E2E 모바일 UX 검토용 긴 업무 제목과 상세 정보';
let taskIDs: string[] = [];
let attendanceIDs: string[] = [];
const writtenDate = dayOfMonth(monthBefore(seoulMonthToday()), 15);

test.beforeAll(async () => {
	taskIDs = await seedTasks([{ title, status: 'planned', participantIDs: [member1ID], size: 'M', startsAtISO: weekStartInstant(), endsAtISO: weekEndInstant() }]);
	try {
		attendanceIDs = await seedAttendanceEvents([{ memberID: member3ID, kind: 'clock_in', occurredAtISO: seoulInstant(writtenDate, '10:00'), originalOccurredAtISO: seoulInstant(writtenDate, '09:00'), editReason: '모바일 UX 검토용 수정 기록' }]);
	} catch (error) { await removeTasks(taskIDs); taskIDs = []; throw error; }
});
test.afterAll(async () => { await cleanupAttendanceEvents(attendanceIDs); await removeTasks(taskIDs); });

async function fits(page: Page, name: string) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
	const output = process.env.MOBILE_UX_SCREENSHOTS;
	if (output) await page.screenshot({ path: `${output}/${name}-${page.viewportSize()!.width}.png` });
}

for (const width of everyLayoutBand) {
	test(`task, directory, attendance and document categories at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await signInToTheCentralPlane(page, `/${exampleCompanySlug}/task`);
		await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
		const filters = await openTaskFilters(page);
		await filters.getByPlaceholder('내용, 목표, 참여자 검색').fill(title);
		await page.keyboard.press('Escape');
		await page.getByRole('tab', { name: '표', exact: true }).click();
		if (width < smallBreakpointWidth) {
			const task = page.getByRole('row').filter({ hasText: title });
			await expect(task).toBeVisible();
			await expect(task).toContainText('M');
			await fits(page, 'task-list');
			await task.locator('[data-slot="select-trigger"]').click();
			await page.getByRole('option', { name: '진행', exact: true }).click();
			await expect.poll(async () => (await taskRowOf(taskIDs[0]))?.status).toBe('in_progress');
			await expect(page.getByRole('button', { name: /시작일/ })).toBeVisible();
			await task.getByText(title, { exact: true }).click();
			await expect(page.getByRole('dialog')).toBeVisible();
			await fits(page, 'task-edit');
			await page.keyboard.press('Escape');
		}
		await page.getByRole('button', { name: '업무 설정', exact: true }).click();
		await page.getByRole('menuitem', { name: '정의 편집', exact: true }).click();
		const definitions = page.getByRole('dialog', { name: '정의 편집', exact: true });
		await expect(definitions).toBeVisible();
		await fits(page, 'task-definitions');
		if (width < smallBreakpointWidth) { await definitions.locator('[data-slot="accordion-trigger"]').first().click(); await fits(page, 'task-size-details'); }
		await page.goto(`/${exampleCompanySlug}/organization`);
		await waitForHydration(page);
		const person = page.getByRole('button').and(page.getByTestId(`organization-person-node-${member1ID}`));
		await expect(person).toBeVisible();
		await fits(page, 'organization');
		await person.click();
		await expect(page.getByTestId('organization-person-detail-panel')).toBeVisible();
		await fits(page, 'organization-detail');
		if (width < largeBreakpointWidth) await page.keyboard.press('Escape');
		await page.goto(`/${exampleCompanySlug}/attendance`);
		await waitForHydration(page);
		await expect(page.getByRole('button', { name: '근무 현황', exact: true }).or(page.getByTestId('attendance-team-dashboard')).first()).toBeVisible();
		await fits(page, 'attendance');
		if (width < smallBreakpointWidth) {
			await page.getByRole('button', { name: '관리', exact: true }).click();
			await page.getByRole('menuitem', { name: '휴가 관리', exact: true }).click();
			const management = page.getByTestId('leave-management-view');
			await expect(management.getByRole('button', { name: member1Email })).toBeVisible();
			await fits(page, 'leave-management');
			await management.getByRole('button', { name: member1Email }).click();
			await expect(page.getByTestId('leave-management-employee-detail-header')).toBeVisible();
			await fits(page, 'leave-management-detail');
			await expect(page.getByRole('dialog').getByTestId('leave-management-refresh')).toBeVisible();
			await page.keyboard.press('Escape');
			if (width === narrowestWidth) {
				await page.route('**/api/v1/tools/company_settings_get/invoke', route => route.fulfill({ status: 503, json: { message: 'test unavailable' } }));
				await management.getByRole('button', { name: member3Email }).click();
				await expect(page.getByRole('dialog').locator('[data-slot="notice"]')).toContainText('직원별 휴가 정보를 불러오지 못했습니다.');
				await expect(page.getByTestId('leave-management-employee-detail-header')).toBeHidden();
				await page.unroute('**/api/v1/tools/company_settings_get/invoke');
				await page.getByRole('dialog').getByTestId('leave-management-refresh').click();
				await expect(page.getByTestId('leave-management-employee-detail-header')).toContainText(member3Email);
				await page.keyboard.press('Escape');
			}
			await page.getByRole('button', { name: /^휴가 관리/ }).click();
			await page.getByRole('menuitem', { name: '수정 내역', exact: true }).click();
			const record = page.locator(`[data-event-id="${attendanceIDs[0]}"]`);
			await expect(record).toBeVisible();
			await expect(record.getByTestId('hand-written-before')).toContainText('09:00');
			await fits(page, 'attendance-hand-written');
			await record.getByTestId('hand-written-undo').click();
			await expect(page.getByTestId('hand-written-undo-dialog')).toBeVisible();
			await fits(page, 'attendance-undo-confirm');
			await page.getByRole('button', { name: '취소', exact: true }).click();
		}
		const topLevelFolders = dataRoomTemplate.categories.filter(category => !category.parent);
		const folder = topLevelFolders[0];
		const subfolders = dataRoomTemplate.categories.filter(category => category.parent === folder.code);
		await page.route('**/api/v1/tools/dataroom_get/invoke', route => route.fulfill({ json: { result: dataRoomAnswer } }));
		await page.route('**/api/v1/tools/company_document_list/invoke', route => route.fulfill({ json: { result: { count: 0, documents: [] } } }));
		await page.route('**/api/v1/tools/dataroom_links_get/invoke', route => route.fulfill({ json: { result: { links: [], shareableCircleIDs: dataRoomTemplate.circles.map(circle => circle.id), downloadableCircleIDs: [] } } }));
		await page.route('**/api/v1/tools/circle_list/invoke', route => route.fulfill({ json: { result: { circles: dataRoomTemplate.circles.map(circle => ({ id: circle.id, name: circle.nameKO, isDefault: true, readableCategories: circle.readableCategories, memberIDs: [], channelName: null, channelID: null })) } } }));
		await page.goto(`/${exampleCompanySlug}/data-room`);
		await waitForHydration(page);
		const browser = page.getByRole('region', { name: '데이터룸', exact: true });
		await expect(browser.getByRole('button')).toHaveCount(topLevelFolders.length);
		await fits(page, 'data-room');
		await browser.getByRole('button', { name: folder.nameKO }).click();
		await expect(browser.getByRole('button')).toHaveCount(subfolders.length);
		await expect(page.getByLabel('breadcrumb').filter({ hasText: folder.nameKO })).toBeVisible();
		await fits(page, 'data-room-folder');
		await page.getByRole('button', { name: '공유', exact: true }).click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await fits(page, 'data-room-share');
		await page.keyboard.press('Escape');
		await page.goto(`/${exampleCompanySlug}/settings/members`);
		await waitForHydration(page);
		await page.getByRole('button', { name: '서클 추가', exact: true }).click();
		const circleEditor = page.getByRole('dialog', { name: '서클 추가', exact: true });
		await expect(circleEditor.getByRole('button', { name: folder.nameKO, exact: true })).toBeVisible();
		await circleEditor.getByRole('button', { name: '하위 분류만 따로 고르기', exact: true }).click();
		await expect(circleEditor.getByRole('button', { name: subfolders[0].nameKO, exact: true })).toBeVisible();
		await fits(page, 'circle-editor');
	});
}

test('switching sections from the mobile navigation keeps the back history where it was', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signInToTheCentralPlane(page, `/${exampleCompanySlug}/task`);
	await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
	const navigation = page.getByRole('navigation', { name: '앱', exact: true });
	const historyBefore = await page.evaluate(() => history.length);
	for (const [label, path] of [['김인턴', `/${exampleCompanySlug}/assistant`], ['일정', `/${exampleCompanySlug}/calendar`], ['메신저', `/${exampleCompanySlug}/messenger`], ['업무', `/${exampleCompanySlug}/task`]]) {
		await navigation.getByRole('link', { name: label, exact: true }).click();
		await expect(page).toHaveURL(new RegExp(`${path}(\\?|$)`));
	}
	expect(await page.evaluate(() => history.length)).toBe(historyBefore);
});
