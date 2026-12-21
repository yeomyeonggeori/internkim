import { expect, test } from '@playwright/test';
import { exampleCompanySlug, member3Email } from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';

test.use({ locale: 'ko-KR' });

const securityPath = `/${exampleCompanySlug}/settings/security`;

test('a member who forgot the current password is led to an email code for the address they signed in with', async ({ page }) => {
	await signInToTheCentralPlane(page, securityPath, member3Email);
	await expect(page.getByRole('textbox', { name: '현재 비밀번호', exact: true })).toBeVisible({ timeout: 20000 });

	await page.getByRole('link', { name: '이메일 코드로 재설정', exact: true }).click();

	await expect(page).toHaveURL(new RegExp(`/auth/claim\\?return=${encodeURIComponent(securityPath)}$`));
	await expect(page.getByText(`${member3Email} 계정으로 로그인되어 있습니다.`, { exact: true })).toBeVisible({ timeout: 20000 });
	await expect(page.getByRole('button', { name: '코드 받기', exact: true })).toBeVisible();
});
