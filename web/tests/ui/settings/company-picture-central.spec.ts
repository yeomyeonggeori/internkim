import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { centralPlaneAdminClient, exampleCompanyID, exampleCompanySlug, member1Email } from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';

test.use({ locale: 'ko-KR' });

const sidewaysPhonePhoto = new URL('../../../../.dependency/blueclaw/chatd/tests/fixtures/sideways-phone-photo.jpg', import.meta.url);

async function keptPicture(): Promise<{ type: string; text: string }> {
	const plane = centralPlaneAdminClient();
	const { data: company } = await plane.from('company').select('profile_image').eq('id', exampleCompanyID).single<{ profile_image: string }>();
	const { data: picture, error } = await plane.storage.from('asset').download(company?.profile_image ?? '');
	if (error) throw error;
	return { type: picture.type, text: Buffer.from(await picture.arrayBuffer()).toString('latin1') };
}

test.afterAll(async () => {
	await centralPlaneAdminClient().from('company').update({ profile_image: null }).eq('id', exampleCompanyID);
});

test('a phone photo chosen as the company picture stands upright and names neither the place nor the phone', async ({ page }) => {
	await signInToTheCentralPlane(page, `/${exampleCompanySlug}/settings/company`, member1Email);
	const basics = page.getByRole('region', { name: '기본 정보', exact: true });
	await expect(basics.getByRole('button', { name: '사진 바꾸기', exact: true })).toBeEnabled({ timeout: 20000 });
	await expect(basics.getByRole('button', { name: '사진 지우기', exact: true })).toBeDisabled();

	await page.getByRole('main').locator('input[type="file"]').setInputFiles(fileURLToPath(sidewaysPhonePhoto));
	await expect(page.getByText('회사 사진을 바꿨습니다.', { exact: true })).toBeVisible({ timeout: 20000 });

	const shown = basics.getByRole('img');
	expect(await shown.evaluate((picture: HTMLImageElement) => [picture.naturalWidth, picture.naturalHeight])).toEqual([72, 96]);
	const kept = await keptPicture();
	expect(kept.type).toBe('image/webp');
	expect(kept.text).not.toMatch(/Exif|EXIF|ICCP|Photoshop/);
});
