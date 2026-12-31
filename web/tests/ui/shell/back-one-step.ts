import { expect, type Locator, type Page } from '@playwright/test';
import { swipeSideways } from '../messenger/swipe-sideways';
import { waitForHydration } from '../support/hydration';

export type ScreenThatOpensSomething = { path: string; opener: RegExp; ownBack?: string };

export const phoneScreen = { viewport: { width: 390, height: 844 }, contextOptions: { reducedMotion: 'reduce' } } as const;

export const stepBack = (page: Page) => page.getByRole('button', { name: '뒤로', exact: true });
export const leaveForMore = (page: Page) => page.getByRole('link', { name: '더보기로 돌아가기', exact: true });

const scrolledBy = (page: Page) =>
	page.locator('[data-app-shell-scroll]').evaluate((shell) => (shell.querySelector('[data-page-scroll]') ?? shell).scrollTop);

export async function leaveFromFarDown(page: Page, entry: Locator): Promise<{ expectToBeBack: () => Promise<void> }> {
	await entry.scrollIntoViewIfNeeded();
	const leftAt = await scrolledBy(page);
	expect(leftAt).toBeGreaterThan(0);
	await entry.click();
	await expect(stepBack(page)).toBeVisible();
	await expect.poll(() => scrolledBy(page)).toBe(0);
	return {
		expectToBeBack: async () => {
			await expect(entry).toBeInViewport();
			await expect.poll(() => scrolledBy(page)).toBe(leftAt);
		}
	};
}

export async function expectBackToTakeOneStep(page: Page, { path, opener, ownBack }: ScreenThatOpensSomething): Promise<void> {
	await page.goto(path);
	await waitForHydration(page);
	const entry = page.getByRole('button', { name: opener });

	const place = await leaveFromFarDown(page, entry);
	await expect(leaveForMore(page)).toHaveCount(0);
	if (ownBack) await expect(page.getByRole('button', { name: ownBack, exact: true })).toHaveCount(0);
	await stepBack(page).click();
	await place.expectToBeBack();
	await expect(page).toHaveURL(new RegExp(`${path}/?$`));

	const nextPlace = await leaveFromFarDown(page, entry);
	await swipeSideways(page.locator('[data-app-shell-scroll]'), 16, 300);
	await expect(leaveForMore(page)).toBeVisible();
	await nextPlace.expectToBeBack();
	await expect(page).toHaveURL(new RegExp(`${path}/?$`));

	await leaveForMore(page).click();
	await expect(page).toHaveURL(/\/more\/?$/);
}
