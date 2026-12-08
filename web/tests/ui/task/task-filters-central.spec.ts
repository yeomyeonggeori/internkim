import { expect, test } from '@playwright/test';
import { member1ID, member2ID } from '../support/central-test-utils';
import {
	chooseTaskFilter,
	openTaskFilters,
	removeTasks,
	seedTasks,
	showEveryParticipant,
	signInToTheTaskBoard,
	taskCard
} from './task-central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ locale: 'ko-KR' });

let seededTaskIDs: string[] = [];
let ownFirstBusinessTaskID = '';
let ownSecondBusinessTaskID = '';
let ownUntypedTaskID = '';
let anotherMembersTaskID = '';

test.beforeAll(async () => {
	seededTaskIDs = await seedTasks([
		{ title: 'E2E 필터 사업하나 업무', status: 'planned', participantIDs: [member1ID], business: '사업하나', type: '기능', size: 'M' },
		{ title: 'E2E 필터 사업둘 업무', status: 'planned', participantIDs: [member1ID], business: '사업둘', type: '회의', size: 'M' },
		{ title: 'E2E 필터 종류 없는 업무', status: 'planned', participantIDs: [member1ID], business: '사업하나', type: null, size: 'M' },
		{ title: 'E2E 필터 다른 구성원 업무', status: 'planned', participantIDs: [member2ID], business: '사업하나', type: '기능', size: 'M' }
	]);
	[ownFirstBusinessTaskID, ownSecondBusinessTaskID, ownUntypedTaskID, anotherMembersTaskID] = seededTaskIDs;
});

test.afterAll(async () => {
	await removeTasks(seededTaskIDs);
	seededTaskIDs = [];
});

test('the board opens on the signed-in member, 전체 brings the rest back and 초기화 undoes it', async ({ page }) => {
	await signInToTheTaskBoard(page);
	await expect(taskCard(page, ownFirstBusinessTaskID)).toBeVisible();
	await expect(taskCard(page, anotherMembersTaskID)).toHaveCount(0);

	await showEveryParticipant(page);
	await expect(taskCard(page, anotherMembersTaskID)).toBeVisible();

	const panel = await openTaskFilters(page);
	await panel.getByRole('button', { name: '초기화' }).click();
	await page.keyboard.press('Escape');
	await expect(taskCard(page, anotherMembersTaskID)).toHaveCount(0);
	await expect(taskCard(page, ownFirstBusinessTaskID)).toBeVisible();
});

test('business, type and search filters keep only the matching tasks', async ({ page }) => {
	await signInToTheTaskBoard(page);

	await chooseTaskFilter(page, '사업', '사업둘');
	await expect(taskCard(page, ownSecondBusinessTaskID)).toBeVisible();
	await expect(taskCard(page, ownFirstBusinessTaskID)).toHaveCount(0);

	const panel = await openTaskFilters(page);
	await panel.getByRole('button', { name: '초기화' }).click();
	await page.keyboard.press('Escape');
	await chooseTaskFilter(page, '종류', '기타');
	await expect(taskCard(page, ownUntypedTaskID)).toBeVisible();
	await expect(taskCard(page, ownFirstBusinessTaskID)).toHaveCount(0);

	const searchPanel = await openTaskFilters(page);
	await searchPanel.getByRole('button', { name: '초기화' }).click();
	await searchPanel.getByPlaceholder('내용, 목표, 참여자 검색').fill('사업둘 업무');
	await page.keyboard.press('Escape');
	await expect(taskCard(page, ownSecondBusinessTaskID)).toBeVisible();
	await expect(taskCard(page, ownFirstBusinessTaskID)).toHaveCount(0);
});
