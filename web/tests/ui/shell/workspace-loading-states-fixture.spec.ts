import { expect, test } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from './workspace-loading-fixture';

test.use({ locale: 'ko-KR' });

test('same-scope memory refresh keeps the list and detail through a failed read', async ({ page }) => {
	const fixture = new WorkspaceLoadingFixture();
	await prepareWorkspaceLoading(page, fixture);
	await page.goto('/example-co/memory');
	await expect(page.locator('#memory-layers-title')).toBeVisible();
	const fact = page.locator('main button[aria-pressed]').filter({ has: page.locator('p') }).first();
	await fact.click();
	const selected = await fact.textContent();
	fixture.hold('person.memory.facts');
	await page.getByRole('main').getByRole('button', { name: '새로고침', exact: true }).click();
	await expect.poll(() => fixture.requested.has('person.memory.facts')).toBe(true);
	await expect(fact).toHaveText(selected ?? '');
	await expect(page.getByTestId('memory-loading-skeleton')).toHaveCount(0);
	fixture.refused.add('person.memory.facts');
	fixture.release('person.memory.facts');
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(fact).toHaveText(selected ?? '');
});
