import { expect, test } from '@playwright/test';
import {
	member1ID,
	member1Name,
	member2ID,
	member2Name,
	member3Email,
	member3ID,
	member3Name
} from '../support/central-test-utils';
import {
	chooseEditorOption,
	editorSelect,
	openEditorSelectOptions,
	openTaskCard,
	taskCard,
	removeTasks,
	seedTasks,
	showEveryParticipant,
	signInToTheTaskBoard,
	taskParticipantIDsOf,
	taskRowOf,
	taskSheet,
	weekEndInstant,
	weekStartDay,
	weekStartInstant,
	type CentralTaskSeed
} from './task-central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ locale: 'ko-KR' });

const everyStatusLabels = ['요청', '예정', '진행', '완료', '일시정지', '기각', '중단'];
const statusLabelsWithoutTheRequestLifecycle = ['예정', '진행', '완료', '일시정지', '중단'];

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

test('the detail sheet shows what the record holds for the task', async ({ page }) => {
	const taskID = await seedOne({
		title: 'E2E 상세 읽기 업무',
		participantIDs: [member1ID, member3ID],
		startsAtISO: weekStartInstant(),
		endsAtISO: weekEndInstant()
	});
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await expect(sheet.getByRole('heading', { name: 'E2E 상세 읽기 업무' })).toBeVisible();
	await expect(sheet.getByText('사업둘', { exact: true })).toBeVisible();
	await expect(sheet.getByText('개선', { exact: true })).toBeVisible();
	await expect(sheet.getByText('L', { exact: true })).toBeVisible();
	await expect(sheet.getByText(member1Name, { exact: true })).toBeVisible();
	await expect(sheet.getByText(member3Name, { exact: true })).toBeVisible();
	const [startYear, startMonth, startDay] = weekStartDay().split('-').map(Number);
	const startDateText = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(startYear, startMonth - 1, startDay));
	await expect(sheet.getByText(startDateText, { exact: true })).toBeVisible();
});

test('an edit saved from the sheet is on the record', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 수정 전 업무' });
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByPlaceholder('업무 제목').fill('E2E 상세 수정 후 업무');
	await chooseEditorOption(page, sheet, '종류', '회의');
	await chooseEditorOption(page, sheet, '상태', '진행');
	const writing = page.waitForResponse((response) => response.url().endsWith('/task_update/invoke'));
	await sheet.getByRole('button', { name: '업무 저장' }).click();
	await expect(sheet).not.toBeVisible();
	expect((await writing).ok()).toBe(true);

	const saved = await taskRowOf(taskID);
	expect(saved?.title).toBe('E2E 상세 수정 후 업무');
	expect(saved?.type).toBe('회의');
	expect(saved?.status).toBe('in_progress');
	expect(saved?.business).toBe('사업둘');
});

test('details written in the sheet show under the task when it is opened again', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 글을 덧붙일 업무' });
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await expect(sheet.getByText('세부 내용이 없습니다.')).toBeVisible();
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByLabel('세부 내용').fill('배경을 적는다\n둘째 줄');
	await sheet.getByRole('button', { name: '업무 저장' }).click();
	await expect(sheet).not.toBeVisible();

	await openTaskCard(page, taskID);
	await expect(taskSheet(page).getByText('배경을 적는다\n둘째 줄')).toBeVisible();
});

test('a task whose end date is today stays open when saved from the sheet', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 오늘 끝나는 업무' });
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.locator('label').filter({ hasText: '종료일' }).getByRole('button').click();
	await page.locator('[data-bits-day][data-today]').click();
	await expect(editorSelect(sheet, '상태')).toHaveText('예정');
	const writing = page.waitForResponse((response) => response.url().endsWith('/task_update/invoke'));
	await sheet.getByRole('button', { name: '업무 저장' }).click();
	await expect(sheet).not.toBeVisible();
	expect((await writing).ok()).toBe(true);

	const saved = await taskRowOf(taskID);
	expect(saved?.status).toBe('planned');
});

test('the sheet closes as soon as save is pressed, and the card says it is saving until the edit is written', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 저장 중 업무' });
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByPlaceholder('업무 제목').fill('E2E 상세 저장 중 업무 수정');
	let releaseWrite = (): void => {};
	const writeHeld = new Promise<void>((resolve) => {
		releaseWrite = resolve;
	});
	await page.route('**/api/v1/tools/task_update/invoke', async (route) => {
		await writeHeld;
		await route.continue();
	});

	await sheet.getByRole('button', { name: '업무 저장' }).click();
	await expect(sheet).not.toBeVisible();
	await expect(taskCard(page, taskID)).toHaveAttribute('data-task-board-pending', 'true');

	releaseWrite();
	await expect(taskCard(page, taskID)).toHaveAttribute('data-task-board-pending', 'false');
	expect((await taskRowOf(taskID))?.title).toBe('E2E 상세 저장 중 업무 수정');
});

test('an edit the record refuses says why and reopens with what was typed', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 저장 거절 업무' });
	await page.route('**/api/v1/tools/task_update/invoke', async (route) => {
		await route.fulfill({
			status: 409,
			contentType: 'application/json',
			body: JSON.stringify({ error: 'task changed since it was read', errorCode: 'record_refused' })
		});
	});
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByPlaceholder('업무 제목').fill('E2E 상세 저장 거절 업무 수정');
	await sheet.getByRole('button', { name: '업무 저장' }).click();
	await expect(sheet).not.toBeVisible();

	await page.getByRole('button', { name: '다시 열기' }).click();
	await expect(sheet).toBeVisible();
	await expect(sheet.getByPlaceholder('업무 제목')).toHaveValue('E2E 상세 저장 거절 업무 수정');
	await expect(sheet.getByText('task changed since it was read')).toBeVisible();
	expect((await taskRowOf(taskID))?.title).toBe('E2E 상세 저장 거절 업무');
});

test('a task the record gives a requester shows that requester and every status', async ({ page }) => {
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

	await sheet.getByRole('button', { name: '업무 수정' }).click();
	expect(await openEditorSelectOptions(page, sheet, '상태')).toEqual(everyStatusLabels);
});

test('a task the record gives no requester offers only the statuses a plain task has', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 요청 없는 업무' });
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await expect(sheet.getByText('요청자')).toHaveCount(0);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	expect(await openEditorSelectOptions(page, sheet, '상태')).toEqual(statusLabelsWithoutTheRequestLifecycle);
});

test('a member who neither participates nor administers is told the sheet is read-only', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 남의 업무', participantIDs: [member1ID] });
	await signInToTheTaskBoard(page, member3Email);
	await showEveryParticipant(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await expect(sheet.getByText('참여자, 요청한 사람, 관리자만 수정할 수 있습니다.')).toBeVisible();
	await expect(sheet.getByRole('button', { name: '업무 수정' })).toHaveCount(0);
	await expect(sheet.getByRole('button', { name: '업무 저장' })).toHaveCount(0);
	await expect(sheet.getByRole('button', { name: '업무 삭제' })).toHaveCount(0);
	await expect(sheet.getByRole('button', { name: /업무 관계|부모 업무 추가|자녀 업무 추가|관계 작업 더보기/ })).toHaveCount(0);
});

test('the member who asked for the work may change it and delete it', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 부탁한 업무', status: 'requested', requesterID: member3ID });
	await signInToTheTaskBoard(page, member3Email);
	await showEveryParticipant(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await expect(sheet.getByRole('button', { name: '업무 저장' })).toBeVisible();
	await expect(sheet.getByRole('button', { name: '업무 삭제' })).toBeVisible();
});

test('somebody sharing work may change it and delete it', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 함께 맡은 업무', participantIDs: [member1ID, member3ID] });
	await signInToTheTaskBoard(page, member3Email);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await expect(sheet.getByRole('button', { name: '업무 저장' })).toBeVisible();
	await expect(sheet.getByRole('button', { name: '업무 삭제' })).toBeVisible();
});

test('a participant added in the sheet is on the record', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 참여자 추가 업무' });
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByRole('combobox', { name: '참여자' }).click();
	await page.getByRole('option', { name: new RegExp(member3Name) }).click();
	await page.keyboard.press('Escape');
	const writing = page.waitForResponse((response) => response.url().endsWith('/task_update/invoke'));
	await sheet.getByRole('button', { name: '업무 저장' }).click();
	await expect(sheet).not.toBeVisible();
	expect((await writing).ok()).toBe(true);

	expect(await taskParticipantIDsOf(taskID)).toEqual([member1ID, member3ID].toSorted());
});

test('a task deleted from the sheet is gone from the record', async ({ page }) => {
	const taskID = await seedOne({ title: 'E2E 상세 삭제할 업무' });
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);

	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	await sheet.getByRole('button', { name: '업무 삭제' }).click();
	const confirmation = page.getByRole('alertdialog').last();
	await expect(confirmation).toBeVisible();
	await confirmation.getByRole('button', { name: '삭제', exact: true }).click();
	await expect(sheet).not.toBeVisible();

	expect(await taskRowOf(taskID)).toBeNull();
});
