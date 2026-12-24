import { expect, test, type Locator, type Page } from '@playwright/test';
import { centralPlaneAdminClient, exampleCompanyID, exampleCompanySlug, member1Email } from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { claimABox, releaseTheClaimedBox, type ClaimedBox } from '../../support/a-claimed-box';
import { shortBoxName } from '../../../src/routes/settings/setup/box-step';

test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ locale: 'ko-KR' });

const setupPath = `/${exampleCompanySlug}/settings/setup`;
let claimed: ClaimedBox[] = [];

async function updateBox(box: ClaimedBox, changes: Record<string, unknown>): Promise<void> {
	const { error } = await centralPlaneAdminClient().from('box').update(changes).eq('public_key', box.publicKey);
	if (error) throw new Error(`updating box ${box.publicKey}: ${error.message}`);
}

function boxNamed(page: Page, name: string): Locator {
	return page.getByRole('group', { name });
}

function factsAbout(page: Page, name: string): Locator {
	return boxNamed(page, name).getByRole('paragraph').filter({ hasText: name });
}

test.beforeAll(async () => {
	const first = await claimABox(centralPlaneAdminClient(), exampleCompanyID);
	const second = await claimABox(centralPlaneAdminClient(), exampleCompanyID);
	claimed = [first, second];
	await updateBox(first, { last_seen_at: new Date().toISOString() });
	await updateBox(second, {
		sealed_company_key: { version: 1, recipient: second.encryptionKey, enc: first.encryptionKey, ciphertext: 'c2VhbGVk' }
	});
});

test.afterAll(async () => {
	for (const box of claimed) await releaseTheClaimedBox(centralPlaneAdminClient(), exampleCompanyID, box);
});

test('each box says whether it is ready, and none says which one runs the company', async ({ page }) => {
	const [first, second] = claimed.map((box) => shortBoxName(box.publicKey));
	await signInToTheCentralPlane(page, setupPath, member1Email);
	await expect(boxNamed(page, first).getByText('준비됨', { exact: true })).toBeVisible({ timeout: 20000 });
	await expect(factsAbout(page, first)).toHaveText(new RegExp(`^\\s*${first}\\s+· 마지막 확인 (방금 전|\\d+분 전)\\s*$`));
	await expect(boxNamed(page, second).getByText('준비 중', { exact: true })).toBeVisible();
	await expect(factsAbout(page, second)).toHaveText(second);
});
