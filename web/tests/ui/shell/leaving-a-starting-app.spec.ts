import { expect, test, type Page } from '@playwright/test';

test.use({ browserName: 'webkit', serviceWorkers: 'block' });

async function holdOnePartOfTheFirstPage(page: Page, partOfTheApp: string): Promise<void> {
	let heldPath = '';
	let pagesStarted = 0;
	page.on('request', (request) => {
		if (request.isNavigationRequest() && request.frame() === page.mainFrame() && !request.redirectedFrom()) pagesStarted += 1;
	});
	await page.route(partOfTheApp, (route) => {
		const path = new URL(route.request().url()).pathname;
		heldPath ||= path;
		if (path !== heldPath || pagesStarted > 1) return route.continue();
	});
}

for (const [part, partOfTheApp] of [
	['a module the app starts with', '**/_app/immutable/chunks/*.js'],
	['a page of the app', '**/_app/immutable/nodes/*.js']
]) {
	test(`leaving while ${part} is still loading goes where it was sent`, async ({ page }) => {
		await holdOnePartOfTheFirstPage(page, partOfTheApp);

		await page.goto('/attendance/', { waitUntil: 'domcontentloaded' });
		await page.goto('/privacy');

		await expect(page).toHaveURL(/\/privacy$/);
	});
}
