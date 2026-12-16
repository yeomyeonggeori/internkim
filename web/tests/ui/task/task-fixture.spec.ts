import { expect, test, type Locator, type Page } from '@playwright/test';
import {
	expectFixtureBoardLoaded,
	fixtureTask,
	november,
	openFixtureTaskScreen,
	taskListOf,
	tasksOverlapping,
	type ToolAnswer
} from './task-fixture-support';
import { openTaskCard, taskSheet } from './task-central-test-utils';
import { everyPhoneScreen } from '../support/screen-widths';

test.use({ locale: 'ko-KR' });

const parentID = '30000000-0000-4000-8000-000000000011';
const childID = '30000000-0000-4000-8000-000000000012';
const laterID = '30000000-0000-4000-8000-000000000018';
const undatedID = '30000000-0000-4000-8000-000000000015';
const completedID = '30000000-0000-4000-8000-000000000016';
const parentTitle = 'Fixture 부모 업무';
const childTitle = 'Fixture 자녀 업무';
const laterTitle = 'Fixture 나중 업무';
const undatedTitle = 'Fixture 날짜 없는 업무';
const completedTitle = 'Fixture 완료 업무';

type TaskDateWrite = { taskHint: string; startsAt?: string; endsAt?: string };

class TaskFixture {
	tasks = [
		fixtureTask(parentID, parentTitle, { startDate: november(2), endDate: november(27) }),
		fixtureTask(childID, childTitle, { parentTaskID: parentID, startDate: november(9), endDate: november(12) }),
		fixtureTask(completedID, completedTitle, { status: 'completed', startDate: november(9), endDate: november(11) }),
		fixtureTask(laterID, laterTitle, { status: 'planned', startDate: november(24), endDate: november(26) }),
		fixtureTask(undatedID, undatedTitle, { status: 'planned' })
	];
	writes: TaskDateWrite[] = [];
	isBoardFailing = false;
	isPeriodFailing = false;
	boardGate = Promise.resolve();
	failingRelationshipReads = 0;

	answer: ToolAnswer = async (tool, input, route) => {
		if (tool === 'task_board_get' && this.isBoardFailing) {
			await route.fulfill({ status: 503, json: { error: 'Task read unavailable' } });
			return true;
		}
		if (tool === 'task_period_list' && this.isPeriodFailing) {
			await route.fulfill({ status: 503, json: { error: 'Task read unavailable' } });
			return true;
		}
		if (tool === 'task_list' && this.failingRelationshipReads > 0) {
			this.failingRelationshipReads -= 1;
			await route.fulfill({ status: 503, json: { error: 'Temporarily unavailable' } });
			return true;
		}
		if (tool === 'task_board_get') await this.boardGate;
		if (tool === 'task_board_get' || tool === 'task_list') {
			await route.fulfill({ json: { result: taskListOf(this.tasks) } });
			return true;
		}
		if (tool === 'task_period_list') {
			const overlapping = tasksOverlapping(this.tasks, input);
			const shown = input.status === 'completed' ? overlapping.filter((task) => task.status === 'completed') : overlapping;
			await route.fulfill({ json: { result: taskListOf(shown) } });
			return true;
		}
		if (tool === 'task_update') {
			const write = input as TaskDateWrite;
			this.writes.push(write);
			const task = this.tasks.find((candidate) => candidate.taskID === write.taskHint);
			if (!task) return false;
			if (write.startsAt !== undefined) task.startDate = write.startsAt;
			if (write.endsAt !== undefined) task.endDate = write.endsAt;
			await route.fulfill({ json: { result: task } });
			return true;
		}
		return false;
	};
}

async function openBoard(page: Page, fixture: TaskFixture): Promise<void> {
	await openFixtureTaskScreen(page, fixture.answer);
	await expectFixtureBoardLoaded(page, childTitle);
}

function roadmapOf(page: Page): Locator {
	return page.getByRole('tabpanel', { name: '로드맵', exact: true });
}

async function openRoadmap(page: Page, fixture: TaskFixture): Promise<void> {
	await openBoard(page, fixture);
	await page.getByRole('tab', { name: '로드맵', exact: true }).click();
	await expect(roadmapOf(page).getByText(parentTitle, { exact: true }).first()).toBeVisible();
}

test('the roadmap shows the window\'s tasks and its week arrows move the window', async ({ page }) => {
	await openRoadmap(page, new TaskFixture());
	const roadmap = roadmapOf(page);
	await expect(roadmap.getByText(childTitle, { exact: true }).first()).toBeVisible();
	await expect(roadmap.getByText(laterTitle, { exact: true })).toHaveCount(0);
	await expect(roadmap.getByText(undatedTitle, { exact: true })).toHaveCount(0);

	await roadmap.getByRole('button', { name: '다음 주' }).click();
	await expect(roadmap.getByText(laterTitle, { exact: true }).first()).toBeVisible();

	await roadmap.getByRole('button', { name: '이전 주' }).click();
	await expect(roadmap.getByText(laterTitle, { exact: true })).toHaveCount(0);
});

test('dragging a roadmap bar moves both dates and saves them', async ({ page }) => {
	const fixture = new TaskFixture();
	await openRoadmap(page, fixture);

	const bar = page.locator(`[data-roadmap-bar="${childID}"]`);
	const box = await bar.boundingBox();
	if (!box) throw new Error('The roadmap draws the child bar');
	const dayWidth = box.width / 4;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2 + dayWidth * 3, box.y + box.height / 2, { steps: 8 });
	await page.mouse.up();

	await expect.poll(() => fixture.writes).toEqual([{ taskHint: childID, startsAt: november(12), endsAt: november(15) }]);
});

test('the table shows the week\'s tasks, and a failed read says so until retried', async ({ page }) => {
	const fixture = new TaskFixture();
	fixture.isPeriodFailing = true;
	await openBoard(page, fixture);

	await page.getByRole('tab', { name: '표', exact: true }).click();
	await expect(page.getByText('Task read unavailable').first()).toBeVisible();

	fixture.isPeriodFailing = false;
	await page.getByRole('button', { name: '새로고침', exact: true }).click();
	await expect(page.getByRole('row', { name: new RegExp(childTitle) })).toBeVisible();
	await expect(page.getByRole('row', { name: new RegExp(laterTitle) })).toHaveCount(0);
});

test('the report tab shows the report', async ({ page }) => {
	await openBoard(page, new TaskFixture());

	await page.getByRole('tab', { name: '보고', exact: true }).click();

	await expect(page.getByText('이번 주간 업무 일별 종류 거리 분포', { exact: true })).toBeVisible();
});

test('a failed report read shows its error without a placeholder that never ends', async ({ page }) => {
	const fixture = new TaskFixture();
	fixture.isPeriodFailing = true;
	await openBoard(page, fixture);

	await page.getByRole('tab', { name: '보고', exact: true }).click();

	await expect(page.getByText('Task read unavailable').first()).toBeVisible();
	await expect(page.locator('[data-task-report-frame]')).toHaveCount(0);
});

test('a remembered empty board claims no tasks only once the current read answers', async ({ page }) => {
	const fixture = new TaskFixture();
	const tasks = fixture.tasks;
	fixture.tasks = [];
	await openFixtureTaskScreen(page, fixture.answer);
	const emptyTitle = page.locator('[data-slot="empty-title"]').filter({ hasText: '아직 업무가 없습니다.', visible: true }).first();
	await expect(page.locator('[data-task-ready="true"]')).toBeVisible();
	await expect(emptyTitle).toBeVisible();

	const gate = Promise.withResolvers<void>();
	fixture.boardGate = gate.promise;
	fixture.tasks = tasks;
	await page.reload();
	await expect(page.locator('[data-task-progress="snapshot"]')).toBeVisible();
	await expect(emptyTitle).toHaveCount(0);

	gate.resolve();
	await expectFixtureBoardLoaded(page, childTitle);
	await expect(emptyTitle).toHaveCount(0);
});

test('a failed board load shows its error', async ({ page }) => {
	const fixture = new TaskFixture();
	fixture.isBoardFailing = true;
	await openFixtureTaskScreen(page, fixture.answer);

	await expect(page.getByText('Task read unavailable').first()).toBeVisible();
});

test('a failed relationship read shows its error and a retry recovers', async ({ page }) => {
	const fixture = new TaskFixture();
	await openBoard(page, fixture);
	await openTaskCard(page, childID);
	const sheet = taskSheet(page);
	await sheet.getByRole('button', { name: '업무 수정' }).click();
	fixture.failingRelationshipReads = 1;

	await sheet.getByRole('button', { name: '업무 관계', exact: true }).click();
	await expect(sheet.getByRole('status')).toContainText('Temporarily unavailable');

	await sheet.getByRole('button', { name: '다시 불러오기', exact: true }).click();
	await expect(sheet.getByRole('button', { name: '자녀 업무 추가' })).toBeVisible();
});

for (const width of everyPhoneScreen) {
	test(`narrow task header stacks period controls cleanly above full-width view tabs at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await openBoard(page, new TaskFixture());

		const layout = await page.evaluate(() => {
			const container = document.querySelector('[data-task-results]');
			const tabsList = container?.querySelector('[data-slot="tabs-list"]');
			const weekTrigger = container?.querySelector('[data-slot="select-trigger"]');
			const buttons = Array.from(container?.querySelectorAll('button') ?? []).filter(
				(button) => button.getAttribute('role') !== 'tab' && button.getAttribute('data-slot') !== 'select-trigger'
			);
			const filterButton = buttons.find((button) => button.getBoundingClientRect().width > 0 && button.closest('[data-task-filter-chips]') === null);
			const settingsButton = buttons.find((button) => button !== filterButton && button.getAttribute('aria-haspopup') === 'menu');
			if (!container || !tabsList || !weekTrigger || !filterButton || !settingsButton) return null;
			const containerBox = container.getBoundingClientRect();
			const tabsBox = tabsList.getBoundingClientRect();
			const weekBox = weekTrigger.getBoundingClientRect();
			const filterBox = filterButton.getBoundingClientRect();
			const settingsBox = settingsButton.getBoundingClientRect();
			return {
				containerWidth: containerBox.width,
				tabsWidth: tabsBox.width,
				tabsTop: tabsBox.top,
				weekTop: weekBox.top,
				weekBottom: weekBox.bottom,
				filterTop: filterBox.top,
				settingsTop: settingsBox.top
			};
		});

		expect(layout).not.toBeNull();
		expect(Math.abs((layout?.weekTop ?? 0) - (layout?.filterTop ?? 0))).toBeLessThan(8);
		expect(Math.abs((layout?.weekTop ?? 0) - (layout?.settingsTop ?? 0))).toBeLessThan(8);
		expect(layout?.tabsTop).toBeGreaterThanOrEqual((layout?.weekBottom ?? 0) - 1);
		expect(layout?.tabsWidth).toBeGreaterThanOrEqual((layout?.containerWidth ?? 0) - 2);
	});
}
