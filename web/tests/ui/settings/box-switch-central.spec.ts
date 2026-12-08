import { expect, test } from '@playwright/test';
import { centralPlaneAdminClient, exampleCompanyID, exampleCompanySlug, member1Email } from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { subscribeTheCompany, unsubscribeTheCompany } from './company-subscription';
import { claimABox, releaseTheClaimedBox, type ClaimedBox } from '../../support/a-claimed-box';
import { shortBoxName } from '../../../src/routes/settings/setup/box-step';

test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ locale: 'ko-KR' });

const setupPath = `/${exampleCompanySlug}/settings/setup`;
const makeServe = '이 박스로 전환';
const switching = /^전환 중$/;

let service: ClaimedBox;
let standby: ClaimedBox;

async function forgetTheMove(): Promise<void> {
	const { error } = await centralPlaneAdminClient().from('box_move').delete().eq('company_id', exampleCompanyID);
	if (error) throw new Error(`forgetting the box move of ${exampleCompanyID}: ${error.message}`);
}

test.beforeAll(async () => {
	const client = centralPlaneAdminClient();
	service = await claimABox(client, exampleCompanyID);
	standby = await claimABox(client, exampleCompanyID, service.encryptionKey);
	await subscribeTheCompany();
});

test.afterAll(async () => {
	const client = centralPlaneAdminClient();
	await forgetTheMove();
	await releaseTheClaimedBox(client, exampleCompanyID, standby);
	await releaseTheClaimedBox(client, exampleCompanyID, service);
	await unsubscribeTheCompany();
});

test('the box a move goes to says it is switching, and nothing offers a second switch until the move ends', async ({ page }) => {
	const { error } = await centralPlaneAdminClient()
		.from('box_move')
		.insert({ company_id: exampleCompanyID, from_box: service.publicKey, to_box: standby.publicKey });
	if (error) throw new Error(`asking a box move for ${exampleCompanyID}: ${error.message}`);

	await signInToTheCentralPlane(page, setupPath, member1Email);
	const standbyCard = page.locator('[data-slot="item"]').filter({ hasText: shortBoxName(standby.publicKey) });
	const status = standbyCard.getByRole('status').filter({ hasText: switching });
	await expect(status).toBeVisible({ timeout: 20000 });
	await expect(page.getByRole('button', { name: makeServe })).toHaveCount(0);

	await forgetTheMove();
	await expect(status).toBeHidden({ timeout: 20000 });
	await expect(standbyCard.getByRole('button', { name: makeServe })).toBeVisible();
});
