import { expect, test } from '@playwright/test';
import { exampleCompanySlug } from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { everyScreen } from '../support/screen-widths';

test.use({ locale: 'ko-KR' });

for (const width of everyScreen) {
	test(`only a signed-in person is offered the field for asking Intern Kim at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		const askField = page.getByLabel('김인턴에게 요청하기', { exact: true }).filter({ visible: true });
		await page.goto(`/${exampleCompanySlug}/task`);
		await expect(page.getByRole('textbox', { name: '이메일' })).toBeVisible();
		await expect(askField).toHaveCount(0);

		await signInToTheCentralPlane(page, `/${exampleCompanySlug}/task`);
		await expect(askField).toHaveCount(1);
	});
}
