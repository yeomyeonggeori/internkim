import { expect, test } from '@playwright/test';
import { removeTasks, signInToTheTaskBoard, taskCard, taskRowTitled } from './task-central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ locale: 'ko-KR' });

const addedTitle = 'E2E 빠른 추가로 적은 업무';
const narrowedTitle = 'E2E 빠른 추가로 맡긴 업무';

let addedTaskIDs: string[] = [];

test.afterAll(async () => {
	await removeTasks(addedTaskIDs);
	addedTaskIDs = [];
});

test('a note adds every task drafted from it, leaving out a person nobody answers to', async ({ page }) => {
	await page.route('**/api/v1/tools/task_draft_get/invoke', (route) =>
		route.fulfill({
			json: {
				toolName: 'task_draft_get',
				outcome: 'succeeded',
				result: { tasks: [{ title: addedTitle }, { title: narrowedTitle, participantPersonHints: ['아무도아닌이름'] }] }
			}
		})
	);
	await signInToTheTaskBoard(page);
	await page.getByRole('button', { name: '업무 추가', exact: true }).click();
	const panel = page.getByRole('dialog', { name: '업무 추가' });
	const note = panel.getByPlaceholder('예: 금요일까지 견적서 정리, 다음 주 화요일 디자인 리뷰');
	await expect(panel.getByRole('button', { name: '추가', exact: true })).toBeDisabled();

	await note.fill('적은 업무 하나, 아무도아닌이름에게 맡긴 업무 하나');
	await panel.getByRole('button', { name: '추가', exact: true }).click();

	await expect(panel.getByRole('listitem').filter({ hasText: addedTitle }).getByLabel('추가함')).toBeVisible();
	const narrowed = panel.getByRole('listitem').filter({ hasText: narrowedTitle });
	await expect(narrowed.getByLabel('추가함')).toBeVisible();
	await expect(narrowed).toContainText('확실하지 않아 뺌: 아무도아닌이름');

	const added = await taskRowTitled(addedTitle);
	const narrowedRow = await taskRowTitled(narrowedTitle);
	expect(added).not.toBeNull();
	expect(narrowedRow).not.toBeNull();
	addedTaskIDs = [added?.id, narrowedRow?.id].filter((id): id is string => id !== undefined);
	await page.keyboard.press('Escape');
	await expect(taskCard(page, addedTaskIDs[0])).toBeVisible();
});
