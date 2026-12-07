import { expect, test, type Locator, type Page } from '@playwright/test';
import { member1ID } from '../support/central-test-utils';
import { openTaskCard, removeTasks, seedTasks, signInToTheTaskBoard, taskSheet } from './task-central-test-utils';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ locale: 'ko-KR' });

const mobileViewport = { width: 390, height: 844 };
const desktopViewport = { width: 1280, height: 900 };

let seededTaskIDs: string[] = [];

test.afterAll(async () => {
	await removeTasks(seededTaskIDs);
	seededTaskIDs = [];
});

function sheetWidth(sheet: Locator): Promise<number> {
	return sheet.evaluate((element) => element.getBoundingClientRect().width);
}

async function openTaskSheet(page: Page) {
	const [taskID] = await seedTasks([
		{ title: 'E2E 시트 폭 확인 업무', status: 'planned', participantIDs: [member1ID] }
	]);
	seededTaskIDs.push(taskID);
	await signInToTheTaskBoard(page);
	await openTaskCard(page, taskID);
	return taskSheet(page);
}

test('a right sheet asking for w-full sm:max-w-xl renders at the full mobile viewport width', async ({ page }) => {
	await page.setViewportSize(mobileViewport);
	const sheet = await openTaskSheet(page);

	expect(await sheetWidth(sheet)).toBe(mobileViewport.width);
});

test('the detail sheet widens to lg:max-w-3xl on desktop and puts the fields beside the details', async ({ page }) => {
	await page.setViewportSize(desktopViewport);
	const sheet = await openTaskSheet(page);

	expect(await sheetWidth(sheet)).toBeCloseTo(768, 0);
	const fields = await sheet.locator('aside').boundingBox();
	const details = await sheet.getByRole('button', { name: '업무 관계', exact: true }).boundingBox();
	expect(fields?.x).toBeGreaterThan((details?.x ?? 0) + (details?.width ?? 0));
});

test('the edit form on desktop narrows back to sm:max-w-xl', async ({ page }) => {
	await page.setViewportSize(desktopViewport);
	const sheet = await openTaskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();

	await expect.poll(() => sheetWidth(sheet)).toBeCloseTo(576, 0);
});
