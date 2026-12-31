import { expect, test, type Page } from '@playwright/test';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { centralPlaneAdminClient, exampleCompanySlug, member3Email, seedPassword } from '../support/central-test-utils';

test.use({ locale: 'ko-KR', viewport: { width: 390, height: 844 } });

function documentsLoadedBy(page: Page): string[] {
	const documents: string[] = [];
	page.on('request', (request) => {
		if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(new URL(request.url()).pathname);
	});
	return documents;
}

test('logging out shows the sign-in form without loading another document first', async ({ page }) => {
	await signInToTheCentralPlane(page, `/${exampleCompanySlug}/settings/profile`, member3Email);
	await expect(page.getByRole('heading', { level: 1, name: '내 프로필' })).toBeVisible({ timeout: 20000 });

	const documents = documentsLoadedBy(page);

	await page.getByRole('main').getByRole('button', { name: '로그아웃', exact: true }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: '로그아웃', exact: true }).click();

	await expect(page.getByRole('textbox', { name: '이메일' })).toBeVisible({ timeout: 20000 });
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await expect(page).toHaveURL(/\/assistant\/?$/);
	expect(documents).toEqual([]);

	await page.getByRole('link', { name: '계정 설정하기' }).click();
	await expect(page).toHaveURL(/\/auth\/claim/);
	expect(documents).toHaveLength(1);
});

test('a person without a company who signs in as another account goes straight to the sign-in form', async ({ page }) => {
	const plane = centralPlaneAdminClient();
	const email = `without-company-${crypto.randomUUID()}@example.com`;
	const { data, error } = await plane.auth.admin.createUser({ email, password: seedPassword, email_confirm: true });
	if (error) throw error;
	try {
		await signInToTheCentralPlane(page, '/assistant/', email);
		await expect(page).toHaveURL(/\/start/, { timeout: 20000 });
		const signInAsAnother = page.getByRole('button', { name: '다른 계정으로 로그인', exact: true });
		await expect(signInAsAnother).toBeVisible();

		const documents = documentsLoadedBy(page);
		await signInAsAnother.click();

		await expect(page.getByRole('textbox', { name: '이메일' })).toBeVisible({ timeout: 20000 });
		await expect(page).toHaveURL(/\/assistant\/?$/);
		expect(documents).toEqual([]);
	} finally {
		await plane.auth.admin.deleteUser(data.user.id);
	}
});
