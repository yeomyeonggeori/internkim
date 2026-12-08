import { expect, test } from '@playwright/test';
import {
	member1ID,
	member2ID,
	member2Name,
	member3Email,
	member3ID,
	member3Name
} from '../support/central-test-utils';
import {
	chooseEditorOption,
	openTaskCard,
	removeTasks,
	seedTasks,
	showEveryParticipant,
	signInToTheTaskBoard,
	taskParticipantIDsOf,
	taskRowOf,
	taskSheet,
	type CentralTaskSeed
} from './task-central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ locale: 'ko-KR' });

let seededTaskIDs: string[] = [];

async function seedOne(task: Partial<CentralTaskSeed> & { title: string }): Promise<string> {
	const [identifier] = await seedTasks([
		{
			status: 'planned',
			participantIDs: [member1ID],
			business: '사업둘',
			type: '개선',
			size: 'L',
			...task
		}
	]);
	seededTaskIDs.push(identifier);
	return identifier;
}

test.afterAll(async () => {
	await removeTasks(seededTaskIDs);
	seededTaskIDs = [];
});

test('an edit saved from the sheet is on the record and shown when the task is opened again', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 수정 전 업무' });
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByPlaceholder('업무 제목').fill('E2E 상세 수정 후 업무');
	await sheet.getByLabel('세부 내용').fill('배경을 적는다\n둘째 줄');
	await chooseEditorOption(page, sheet, '종류', '회의');
	await chooseEditorOption(page, sheet, '상태', '진행');
	await sheet.getByRole('combobox', { name: '참여자' }).click();
	await page.getByRole('option', { name: new RegExp(member3Name) }).click();
	await page.keyboard.press('Escape');
	await sheet.getByRole('button', { name: '업무 저장' }).click();
	await expect(sheet).not.toBeVisible();

	await expect.poll(async () => (await taskRowOf(taskID))?.title).toBe('E2E 상세 수정 후 업무');
	const saved = await taskRowOf(taskID);
	expect(saved?.type).toBe('회의');
	expect(saved?.status).toBe('in_progress');
	expect(saved?.business).toBe('사업둘');
	expect(await taskParticipantIDsOf(taskID)).toEqual([member1ID, member3ID].toSorted());

	await openTaskCard(page, taskID);
	await expect(taskSheet(page).getByText('배경을 적는다\n둘째 줄')).toBeVisible();
});

test('a task deleted from the sheet is gone from the record', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 삭제할 업무' });
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByRole('button', { name: '업무 삭제' }).click();
	await page.getByRole('alertdialog').last().getByRole('button', { name: '삭제', exact: true }).click();
	await expect(sheet).not.toBeVisible();

	await expect.poll(() => taskRowOf(taskID)).toBeNull();
});

test('a task the record gives a requester shows that requester', async ({ page }) => {
	const taskID = await seedOne({
		title: 'E2E 상세 요청받은 업무',
		status: 'requested',
		requesterID: member2ID
	});
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await expect(sheet.getByText('요청자')).toBeVisible();
	await expect(sheet.getByText(member2Name, { exact: true })).toBeVisible();
});

test('a member who neither participates nor administers cannot change the task', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 남의 업무', participantIDs: [member1ID] });
	await signInToTheTaskBoard(page, member3Email);
	await showEveryParticipant(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await expect(sheet.getByText('참여자, 요청한 사람, 관리자만 수정할 수 있습니다.')).toBeVisible();
	await expect(sheet.getByRole('button', { name: '업무 수정' })).toHaveCount(0);
	await expect(sheet.getByRole('button', { name: '업무 삭제' })).toHaveCount(0);
});
