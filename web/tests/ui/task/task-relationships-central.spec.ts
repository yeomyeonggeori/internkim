import { expect, test } from '@playwright/test';
import { member1ID } from '../support/central-test-utils';
import {
	openTaskCard,
	removeTasks,
	seedTasks,
	signInToTheTaskBoard,
	taskRowOf,
	taskSheet,
	type CentralTaskStatus
} from './task-central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ locale: 'ko-KR' });

const parentTitle = 'E2E 관계 부모 업무';
const childTitle = 'E2E 관계 남은 자녀 업무';
const looseChildTitle = 'E2E 관계 자녀가 될 업무';
const looseParentlessTitle = 'E2E 관계 부모를 고를 업무';

let seededTaskIDs: string[] = [];
let parentTaskID = '';
let childTaskID = '';
let looseChildTaskID = '';
let looseParentlessTaskID = '';

async function seedTask(title: string, status: CentralTaskStatus, parentID?: string): Promise<string> {
	const [identifier] = await seedTasks([
		{
			title,
			status,
			participantIDs: [member1ID],
			business: '사업하나',
			type: '기능',
			size: 'M',
			...(parentID ? { parentTaskID: parentID } : {})
		}
	]);
	seededTaskIDs.push(identifier);
	return identifier;
}

test.beforeAll(async () => {
	parentTaskID = await seedTask(parentTitle, 'in_progress');
	childTaskID = await seedTask(childTitle, 'planned', parentTaskID);
	looseChildTaskID = await seedTask(looseChildTitle, 'planned');
	looseParentlessTaskID = await seedTask(looseParentlessTitle, 'planned');
});

test.afterAll(async () => {
	await removeTasks(seededTaskIDs);
	seededTaskIDs = [];
});

test('the detail shows the children under a parent and the parent above a child', async ({ page }) => {
	await signInToTheTaskBoard(page);

	await openTaskCard(page, parentTaskID);
	await expect(taskSheet(page).getByRole('region', { name: '자녀 업무' }).getByText(childTitle)).toBeVisible();
	await page.keyboard.press('Escape');

	await openTaskCard(page, childTaskID);
	await expect(taskSheet(page).getByText(parentTitle)).toBeVisible();
});

test('a child chosen in the sheet is a child on the record', async ({ page }) => {
	await signInToTheTaskBoard(page);
	await openTaskCard(page, parentTaskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByRole('button', { name: '업무 관계', exact: true }).click();
	await sheet.getByRole('button', { name: '자녀 업무 추가' }).click();
	const selector = page.getByRole('dialog', { name: '자녀 업무' });
	await selector.getByPlaceholder('자녀 업무 검색').fill(looseChildTitle);
	await selector.getByRole('option', { name: new RegExp(looseChildTitle) }).click();
	await selector.getByRole('button', { name: '선택한 업무 연결' }).click();
	await expect(selector).not.toBeVisible();

	await expect.poll(async () => (await taskRowOf(looseChildTaskID))?.parent_task_id).toBe(parentTaskID);
	await expect(sheet.getByText(looseChildTitle)).toBeVisible();
});

test('a parent chosen in the sheet is the parent on the record', async ({ page }) => {
	await signInToTheTaskBoard(page);
	await openTaskCard(page, looseParentlessTaskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByRole('button', { name: '업무 관계', exact: true }).click();
	await sheet.getByRole('button', { name: '부모 업무 추가' }).click();
	const selector = page.getByRole('dialog', { name: '부모 업무' });
	await selector.getByPlaceholder('부모 업무 검색').fill(parentTitle);
	await selector.getByRole('option', { name: new RegExp(parentTitle) }).click();
	await expect(selector).not.toBeVisible();

	await expect.poll(async () => (await taskRowOf(looseParentlessTaskID))?.parent_task_id).toBe(parentTaskID);
});
