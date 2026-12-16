import { expect, test } from '@playwright/test';
import { member1ID } from '../support/central-test-utils';
import {
	expectTaskStatus,
	openTaskFilters,
	removeTasks,
	seedTasks,
	signInToTheTaskBoard,
	weekEndInstant,
	weekStartInstant
} from './task-central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ locale: 'ko-KR' });

const taskTitle = 'E2E 목록 보통 업무';

let seededTaskIDs: string[] = [];

test.beforeAll(async () => {
	seededTaskIDs = await seedTasks([
		{
			title: taskTitle,
			status: 'planned',
			participantIDs: [member1ID],
			business: '사업하나',
			type: '기능',
			size: 'M',
			startsAtISO: weekStartInstant(),
			endsAtISO: weekEndInstant()
		}
	]);
});

test.afterAll(async () => {
	await removeTasks(seededTaskIDs);
	seededTaskIDs = [];
});

test('the table shows this week\'s tasks and a status chosen there is saved', async ({ page }) => {
	await signInToTheTaskBoard(page);
	const panel = await openTaskFilters(page);
	await panel.getByPlaceholder('내용, 목표, 참여자 검색').fill('E2E 목록');
	await page.keyboard.press('Escape');
	await page.getByRole('tab', { name: '표', exact: true }).click();
	const row = page.getByRole('row', { name: new RegExp(taskTitle) });
	await expect(row).toBeVisible();

	await row.getByRole('button', { name: '예정', exact: true }).click();
	await page.getByRole('option', { name: '진행', exact: true }).click();

	await expectTaskStatus(seededTaskIDs[0], 'in_progress');
	await expect(row.getByRole('button', { name: '진행', exact: true })).toBeVisible();
});
