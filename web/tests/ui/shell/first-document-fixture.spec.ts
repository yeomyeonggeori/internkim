import { globSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { usesAppShell, usesWebAuthGate } from '../../../src/lib/app-shell';
import { waitForHydration } from '../support/hydration';
import { prepareWorkspaceLoading, WorkspaceLoadingFixture } from './workspace-loading-fixture';

const company = '/example-co';
const pagesOnlyPreviewBuildsDraw = ['/attendance/stack-preview'];
const applicationScripts = '**/_app/immutable/**/*.js';

class UnansweredFixture extends WorkspaceLoadingFixture {
	override waitFor(): Promise<void> {
		return new Promise(() => {});
	}
}

const pagePaths = globSync('src/routes/**/+page.svelte')
	.map((file) => file.replace(/^src\/routes/, '').replace(/\/\+page\.svelte$/, '').replace(/\[\w+\]/g, 'sample'))
	.filter((path) => usesWebAuthGate(path) && !pagesOnlyPreviewBuildsDraw.includes(path))
	.sort();

test.use({ locale: 'ko-KR' });

test.describe('before any script runs', () => {
	test.use({ javaScriptEnabled: false });

	for (const path of pagePaths) {
		test(`${path} arrives as a page rather than a blank body`, async ({ page }) => {
			const response = await page.goto(`${company}${path}`);
			expect(response?.status()).toBe(200);
			const body = page.locator(usesAppShell(path) ? '[data-app-shell-scroll]' : 'body');
			await expect(body.getByText(/\S/).or(body.locator('[data-slot="skeleton"]')).first()).toBeAttached();
		});
	}

	for (const path of ['/assistant', '/messenger', '/task']) {
		test(`${path} arrives with one message field on a phone`, async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			await page.goto(`${company}${path}`);
			await expect(page.locator('.channel-composer').filter({ visible: true })).toHaveCount(1);
		});
	}

	test('the calendar leaves the month to the viewer, whose date the server does not know', async ({ page }) => {
		await page.goto(`${company}/calendar`);
		await expect(page.getByRole('button', { name: '오늘', exact: true })).toBeVisible();
		await expect(page.getByText(/\d{4}년/)).toHaveCount(0);
	});
});

test.describe('once the app takes over', () => {
	for (const path of pagePaths) {
		test(`${path} carries on from the document the server sent`, async ({ page }) => {
			const brokenTakeovers: string[] = [];
			page.on('console', (message) => {
				if (/hydration_mismatch|Failed to hydrate|Contained an error/.test(message.text())) brokenTakeovers.push(message.text());
			});
			await prepareWorkspaceLoading(page, new UnansweredFixture());
			await page.goto(`${company}${path}`);
			await waitForHydration(page);
			expect(brokenTakeovers).toEqual([]);
		});
	}
});

test('a signed-in member sees the page while the membership check is unanswered', async ({ page }) => {
	const fixture = new WorkspaceLoadingFixture();
	await prepareWorkspaceLoading(page, fixture);
	const membership = Promise.withResolvers<void>();
	await page.route('**/api/member/me', async (route) => {
		await membership.promise;
		await route.fallback();
	});
	await page.goto(`${company}/crm`);
	await expect(page.getByRole('tab', { name: '관계처' })).toBeVisible();
	membership.resolve();
	await expect(page.getByText('예시 파트너 1').first()).toBeVisible();
});

test('a button is not pressable before the app can answer it', async ({ page }) => {
	await page.route(applicationScripts, (route) => route.abort());
	await prepareWorkspaceLoading(page, new WorkspaceLoadingFixture());
	await page.goto(`${company}/settings/members`);
	const invite = page.getByRole('button', { name: '구성원 초대' });
	await expect(invite).toBeVisible();
	await expect(invite).toHaveCSS('pointer-events', 'none');
	await expect(page.locator('[data-app-shell-scroll]').getByRole('link', { name: '알림' })).toHaveCSS('pointer-events', 'auto');
});

test('a signed-out visitor is not shown a page before the sign-in form', async ({ page }) => {
	await page.route(applicationScripts, (route) => route.abort());
	await page.goto(`${company}/crm`);
	await expect(page.getByText('관계처', { exact: true }).first()).toBeAttached();
	await expect(page.getByText('관계처', { exact: true }).first()).toBeHidden();
});
