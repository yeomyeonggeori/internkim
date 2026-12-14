import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from './workspace-loading-fixture';
import { everyScreen } from '../support/screen-widths';

const output = process.env.SKELETON_FIDELITY_DIRECTORY;
test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

async function settle(page: Page): Promise<void> {
	await page.evaluate(async () => {
		await document.fonts.ready;
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		for (const element of document.querySelectorAll('main, [data-app-shell-scroll]')) element.scrollTo({ top: 0, behavior: 'instant' });
		window.scrollTo({ top: 0, behavior: 'instant' });
		await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
	});
}

async function box(locator: Locator) {
	await expect(locator).toBeVisible();
	const bounds = await locator.boundingBox();
	if (!bounds) throw new Error('Visible element has no bounding box');
	return bounds;
}

async function headings(locator: Locator): Promise<string[]> {
	return locator.locator('th:visible').evaluateAll(elements => elements.map(element => {
		const clone = element.cloneNode(true);
		if (!(clone instanceof HTMLElement)) return '';
		for (const hidden of clone.querySelectorAll('.sr-only')) hidden.remove();
		return clone.textContent?.trim() ?? '';
	}));
}

async function capture(page: Page, name: string, anchor: Locator): Promise<void> {
	if (!output) return;
	await mkdir(output, { recursive: true });
	const readScroll = () => page.evaluate(() => ({ windowX: window.scrollX, windowY: window.scrollY, regions: Array.from(document.querySelectorAll('main, [data-app-shell-scroll], [role="tabpanel"]')).map(element => ({ tag: element.tagName, role: element.getAttribute('role'), top: element.scrollTop, left: element.scrollLeft })) }));
	const before = { scroll: await readScroll(), anchor: await box(anchor) };
	await page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled' });
	const after = { scroll: await readScroll(), anchor: await box(anchor) };
	expect(after).toEqual(before);
	await writeFile(`${output}/${name}.json`, JSON.stringify({ route: new URL(page.url()).pathname, viewport: page.viewportSize(), reducedMotionVerified: await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), populatedReady: name.endsWith('-ready'), before, after }, null, 2));
}

for (const width of everyScreen) {
	test(`crm loading preserves loaded structure at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const fixture = new WorkspaceLoadingFixture();
		fixture.hold('crm_organization_list');
		await prepareWorkspaceLoading(page, fixture);
		await page.goto('/example-co/crm');
		await expect.poll(() => fixture.requested.has('crm_organization_list')).toBe(true);
		const loading = page.getByTestId('crm-loading-skeleton');
		await expect(loading).toBeVisible();
		await settle(page);
		const table = page.locator('main table').filter({ visible: true });
		const pending = await box(table);
		const pendingHeaders = await headings(table);
		await capture(page, `crm-${width}-loading`, table);
		fixture.release('crm_organization_list');
		await expect(loading).toHaveCount(0);
		await settle(page);
		const ready = await box(table);
		await capture(page, `crm-${width}-ready`, table);
		expect(Math.abs(pending.x - ready.x)).toBeLessThanOrEqual(1);
		expect(Math.abs(pending.y - ready.y)).toBeLessThanOrEqual(1);
		expect(Math.abs(pending.width - ready.width)).toBeLessThanOrEqual(1);
		expect(pendingHeaders).toEqual(await headings(table));
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
	});

	test(`organization names the company while its people are awaited at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		const fixture = new WorkspaceLoadingFixture();
		fixture.hold('person_list');
		await prepareWorkspaceLoading(page, fixture);
		await page.goto('/example-co/organization');
		const loading = page.getByTestId('organization-skeleton');
		await expect(loading.locator('[data-member-skeleton]').filter({ visible: true }).first()).toBeVisible();
		await settle(page);
		const companyName = page.locator('main').getByText('전체', { exact: true }).filter({ visible: true }).last();
		const pending = await box(companyName);
		await capture(page, `organization-${width}-loading`, companyName);
		fixture.release('person_list');
		await expect(loading).toHaveCount(0);
		await expect(page.locator('[data-testid^="organization-person-card-"]').first()).toBeVisible();
		await settle(page);
		const ready = await box(companyName);
		await capture(page, `organization-${width}-ready`, companyName);
		expect(Math.abs(pending.x - ready.x)).toBeLessThanOrEqual(1);
		expect(Math.abs(pending.y - ready.y)).toBeLessThanOrEqual(1);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
	});
}
