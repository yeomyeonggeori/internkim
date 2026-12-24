import { expect, test } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';
import { everyScreen } from '../support/screen-widths';

const creditsTool = 'company_credits_get';

for (const width of everyScreen) {
	test(`a person sees no usage card before the company is known to subscribe at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const fixture = new WorkspaceLoadingFixture();
		fixture.hold(creditsTool);
		await prepareWorkspaceLoading(page, fixture);
		await page.goto('/example-co/settings/my-agent');
		await expect.poll(() => fixture.requested.has(creditsTool)).toBe(true);
		await expect(page.getByRole('main').locator('[data-slot="card-title"]').first()).toHaveText('김인턴이 나를 대하는 방식');
	});
}
