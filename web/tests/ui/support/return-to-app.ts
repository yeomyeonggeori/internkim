import type { Page } from '@playwright/test';
import { sessionRevalidationMinimumAwayMs } from '../../../src/lib/revalidate-on-return';

export async function returnToAppAfterBeingAway(page: Page): Promise<void> {
	await page.evaluate(() => window.dispatchEvent(new Event('blur')));
	const leftAt = await page.evaluate(() => Date.now());
	await page.clock.setFixedTime(leftAt + sessionRevalidationMinimumAwayMs);
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}
