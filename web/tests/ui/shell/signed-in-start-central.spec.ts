import { expect, test } from '@playwright/test';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { exampleCompanySlug } from '../support/central-test-utils';

test.use({ locale: 'ko-KR' });

test('a signed-in member who opens the zone root reaches attendance', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signInToTheCentralPlane(page, `/${exampleCompanySlug}/task`);
	await expect(page.locator('[data-task-ready="true"]')).toBeVisible();

	await page.goto('/');
	await expect(page).toHaveURL(new RegExp(`/${exampleCompanySlug}/attendance/?$`));
});
