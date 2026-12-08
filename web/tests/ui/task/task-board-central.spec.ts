import { expect, test } from '@playwright/test';
import { member1ID, member1Name, member2ID } from '../support/central-test-utils';
import {
	dragCardOntoColumn,
	expectTaskStatus,
	openTaskCard,
	removeTasks,
	seedTasks,
	signInToTheTaskBoard,
	taskCard,
	taskParticipantIDsOf,
	taskRowTitled,
	taskSheet,
	weekEndInstant,
	weekStartInstant,
	type CentralTaskStatus
} from './task-central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ locale: 'ko-KR' });

const boardStatuses: CentralTaskStatus[] = ['requested', 'planned', 'in_progress', 'completed', 'paused'];

let seededTaskIDs: string[] = [];
const taskIDByStatus = new Map<CentralTaskStatus, string>();

test.beforeAll(async () => {
	const identifiers = await seedTasks(
		boardStatuses.map((status) => ({
			title: `E2E 보드 ${status}`,
			status,
			participantIDs: [member1ID],
			business: '사업하나',
			type: '기능',
			size: 'M',
			startsAtISO: weekStartInstant(),
			endsAtISO: weekEndInstant(),
			...(status === 'requested' ? { requesterID: member2ID } : {})
		}))
	);
	seededTaskIDs.push(...identifiers);
	boardStatuses.forEach((status, index) => taskIDByStatus.set(status, identifiers[index]));
});

test.afterAll(async () => {
	await removeTasks(seededTaskIDs);
	seededTaskIDs = [];
});

test('the board shows this week\'s tasks and a card opens its details', async ({ page }) => {
	await signInToTheTaskBoard(page);

	for (const status of boardStatuses) {
		await expect(taskCard(page, taskIDByStatus.get(status) ?? '')).toBeVisible();
	}

	await openTaskCard(page, taskIDByStatus.get('in_progress') ?? '');
	const sheet = taskSheet(page);
	await expect(sheet.getByRole('heading', { name: 'E2E 보드 in_progress' })).toBeVisible();
	await expect(sheet.getByText('사업하나', { exact: true })).toBeVisible();
	await expect(sheet.getByText(member1Name, { exact: true })).toBeVisible();
});

test('a card dragged into another column saves that status', async ({ page }) => {
	const plannedTaskID = taskIDByStatus.get('planned') ?? '';
	await signInToTheTaskBoard(page);

	await dragCardOntoColumn(page, plannedTaskID, 'in_progress');

	await expectTaskStatus(plannedTaskID, 'in_progress');
	await page.reload();
	await expect(taskCard(page, plannedTaskID)).toBeVisible();
});

test('the column add button creates a task in that column', async ({ page }) => {
	const title = 'E2E 보드 진행 칼럼에서 추가한 업무';
	await signInToTheTaskBoard(page);

	await page.getByRole('button', { name: '진행 업무 추가' }).first().click();
	const sheet = taskSheet(page);
	await sheet.getByPlaceholder('업무 제목').fill(title);
	await sheet.getByRole('button', { name: '업무 저장' }).click();
	await expect(sheet).not.toBeVisible();

	await expect.poll(() => taskRowTitled(title)).not.toBeNull();
	const written = await taskRowTitled(title);
	if (!written) return;
	seededTaskIDs.push(written.id);
	expect(written.status).toBe('in_progress');
	expect(await taskParticipantIDsOf(written.id)).toEqual([member1ID]);
	await expect(taskCard(page, written.id)).toBeVisible();
});
