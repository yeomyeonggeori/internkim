import { expect, test, type Page } from '@playwright/test';
import { mockBuzzDisabled } from '../messenger/buzz-test-routes';
import { waitForHydration } from '../support/hydration';
import { phoneScreen } from './back-one-step';
import { holdSwipe } from './hold-swipe';

const facts = [...Array.from({ length: 30 }, (_, index) => `기억 ${index + 1}`), '맨 아래 기억'].map((content, index) => ({
	factID: `fact-${index}`, originID: `origin-${index}`, scopeType: 'person', isStatic: true, content, importance: 4, storageStrength: 1, createdAt: '2026-08-01T09:00:00Z', triggerPhrases: []
}));

test.use(phoneScreen);

test.beforeEach(async ({ page }) => {
	await mockBuzzDisabled(page);
	await page.route('**/admin/api/locale', (route) => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/memory/api/facts?**', (route) =>
		route.fulfill({ json: { personID: 'tester', layers: [{ scopeType: 'person', scopeID: 'tester' }], index: { embeddingModel: 'fixture', current: facts.length, stale: 0 }, facts } })
	);
});

const currentPage = (page: Page) => page.locator('[data-app-shell-scroll]');
const pageBehind = (page: Page) => page.locator('[data-back-underlay]');

test('More shows behind a screen being swiped away, also when that screen was opened directly', async ({ page }) => {
	await page.goto('/memory');
	await waitForHydration(page);
	await expect(pageBehind(page)).toHaveCount(0);

	const swipe = await holdSwipe(currentPage(page), 16, 300);
	await expect(pageBehind(page).getByText('데이터룸', { exact: true })).toBeInViewport();
	await swipe.letGo();
	await expect(page).toHaveURL(/\/more\/?$/);
	await expect(pageBehind(page)).toHaveCount(0);
	await expect(page.getByRole('link', { name: '데이터룸' })).toBeInViewport();
});

test('the list shows behind an opened memory where it was left', async ({ page }) => {
	await page.goto('/memory');
	await waitForHydration(page);
	await page.getByRole('button', { name: /맨 아래 기억/ }).click();
	await expect(page.getByRole('button', { name: '뒤로', exact: true })).toBeVisible();

	const swipe = await holdSwipe(currentPage(page), 16, 300);
	await expect(pageBehind(page).getByText('맨 아래 기억')).toBeInViewport();
	await swipe.letGo();
	await expect(pageBehind(page)).toHaveCount(0);
	await expect(page.getByRole('button', { name: /맨 아래 기억/ })).toBeInViewport();
});

test('settings shows behind one of its sections, and stays put when the swipe is let go early', async ({ page }) => {
	await page.goto('/settings/');
	await waitForHydration(page);
	await page.getByRole('link', { name: '알림' }).click();
	await expect(page).toHaveURL(/\/settings\/notifications\/?$/);

	const early = await holdSwipe(currentPage(page), 16, 190);
	await expect(pageBehind(page).getByText('알림', { exact: true }).filter({ visible: true }).first()).toBeInViewport();
	await early.letGo();
	await expect(pageBehind(page)).toHaveCount(0);
	await expect(page).toHaveURL(/\/settings\/notifications\/?$/);

	const swipe = await holdSwipe(currentPage(page), 16, 300);
	await swipe.letGo();
	await expect(page).toHaveURL(/\/settings\/?$/);
	await expect(pageBehind(page)).toHaveCount(0);
});

test('a section whose address only lost its invite mark goes back to settings', async ({ page }) => {
	await page.goto('/settings/members?invite=1');
	await waitForHydration(page);
	await expect(page).toHaveURL(/\/settings\/members\/?$/);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	const swipe = await holdSwipe(currentPage(page), 16, 300);
	await swipe.letGo();
	await expect(page).toHaveURL(/\/settings\/?$/);
	await expect(currentPage(page)).toBeInViewport();
});
