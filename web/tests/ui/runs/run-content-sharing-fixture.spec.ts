import { expect, test, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';
import { everyScreen, mediumBreakpointWidth } from '../support/screen-widths';

const colleaguesRunID = 'dev-task-run-002';
const askedAboutRunID = 'dev-task-run-003';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

async function open(page: Page, width: number, path: string) {
	await page.setViewportSize({ width, height: 900 });
	await prepareWorkspaceLoading(page, new WorkspaceLoadingFixture());
	await page.goto(`/example-co${path}`);
}

for (const width of everyScreen) {
	test(`an administrator sees that a colleague's run happened and asks to read it at ${width}px`, async ({ page }) => {
		await open(page, width, '/runs');
		const rows = page.locator(width < mediumBreakpointWidth ? '[data-task-run-mobile-list] > *' : 'tbody tr');
		await expect(rows.nth(1)).toContainText('비공개');
		await expect(rows.nth(1)).not.toContainText('개발 확인용 작업 기록 2');
		await expect(rows.first()).toContainText('개발 확인용 작업 기록 1');
		await page.screenshot({ path: test.info().outputPath('list.png') });

		await rows.nth(1).click();
		await expect(page).toHaveURL(new RegExp(`${colleaguesRunID}$`));
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('박예시 님의 작업');
		await expect(page.getByText('image_generate')).toBeVisible();
		await page.screenshot({ path: test.info().outputPath('withheld.png') });
		await page.getByRole('button', { name: '내용 보기 요청', exact: true }).click();
		await expect(page.getByText('박예시 님의 답을 기다리고 있습니다', { exact: false })).toBeVisible();
		await expect(page.getByRole('button', { name: '내용 보기 요청', exact: true })).toHaveCount(0);
		await page.screenshot({ path: test.info().outputPath('asked.png') });
	});

	test(`the person a run belongs to shares it and takes that back at ${width}px`, async ({ page }) => {
		await open(page, width, `/runs/${askedAboutRunID}`);
		await expect(page.getByText('박예시 님이 이 작업의 내용을 보고 싶어 합니다', { exact: true })).toBeVisible();
		await page.screenshot({ path: test.info().outputPath('asked-about.png') });
		await page.getByRole('button', { name: '보여 주기', exact: true }).click();
		await expect(page.getByText('박예시 님에게 보여 주고 있습니다', { exact: true })).toBeVisible();
		await page.screenshot({ path: test.info().outputPath('shared.png') });
		await page.getByRole('button', { name: '그만 보여 주기', exact: true }).click();
		await expect(page.getByText('박예시 님에게 보여 주고 있습니다', { exact: true })).toHaveCount(0);
	});
}
