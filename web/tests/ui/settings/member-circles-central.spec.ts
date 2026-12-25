import { expect, test, type Locator, type Page } from '@playwright/test';
import {
	centralPlaneAdminClient,
	exampleCompanyID,
	exampleCompanySlug,
	member1Email,
	member3Email,
	member3ID,
	member3Name
} from '../support/central-test-utils';
import { signInToTheCentralPlane } from '../support/central-plane-sign-in';
import { everyScreen, phoneWidth } from '../support/screen-widths';

test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ locale: 'ko-KR' });

const addedCircle = { id: 'finance', name: '재무' };
const newCircle = { id: 'sample-circle', name: '예시 서클' };

type Membership = { circle_id: string };

async function membershipsOfMember(): Promise<Membership[]> {
	const { data, error } = await centralPlaneAdminClient()
		.from('circle_member')
		.select('*')
		.eq('member_id', member3ID)
		.returns<Membership[]>();
	if (error) throw error;
	return data;
}

async function circleIDsOfMember(): Promise<string[]> {
	return (await membershipsOfMember()).map((membership) => membership.circle_id).sort();
}

function memberIn(page: Page, width: number): Locator {
	const everyone = page.getByRole('region', { name: '전체', exact: true });
	return everyone.getByRole(width === phoneWidth ? 'listitem' : 'row').filter({ hasText: member3Email });
}

function circleRow(page: Page): Locator {
	const edit = page.getByRole('button', { name: `${addedCircle.name} 편집`, exact: true });
	return page.getByRole('region', { name: '서클', exact: true }).getByRole('listitem').filter({ has: edit });
}

async function pressCircleOf(page: Page, member: Locator): Promise<void> {
	await member.getByRole('button', { name: `${member3Name} 작업`, exact: true }).click();
	await page.getByRole('menuitem', { name: '서클 선택', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: `${member3Name} 님의 서클 선택`, exact: true });
	await dialog.getByRole('button', { name: addedCircle.name, exact: true }).click();
	await dialog.getByRole('button', { name: '저장', exact: true }).click();
	await expect(dialog).toHaveCount(0, { timeout: 20000 });
}

let membershipsBefore: Membership[] = [];

test.beforeAll(async () => {
	membershipsBefore = await membershipsOfMember();
});

test.afterAll(async () => {
	const plane = centralPlaneAdminClient();
	const { error: removalError } = await plane.from('circle_member').delete().eq('member_id', member3ID);
	if (removalError) throw removalError;
	const { error: restoreError } = await plane.from('circle_member').insert(membershipsBefore);
	if (restoreError) throw restoreError;
	const { error: circleError } = await plane.from('circle').delete().eq('company_id', exampleCompanyID).eq('id', newCircle.id);
	if (circleError) throw circleError;
});

for (const width of everyScreen) {
	test(`an administrator puts a person in a circle and takes them out again at ${width}px`, async ({ page }) => {
		const circleIDsBefore = await circleIDsOfMember();
		expect(circleIDsBefore).not.toContain(addedCircle.id);
		await page.setViewportSize({ width, height: 900 });
		await signInToTheCentralPlane(page, `/${exampleCompanySlug}/settings/members`, member1Email);
		const member = memberIn(page, width);
		await expect(member).toBeVisible({ timeout: 20000 });
		await expect(circleRow(page)).toBeVisible({ timeout: 20000 });
		await expect(member.getByText(addedCircle.name, { exact: true })).toHaveCount(0);
		await expect(circleRow(page)).not.toContainText(member3Name);

		await pressCircleOf(page, member);
		await expect(member.getByText(addedCircle.name, { exact: true })).toBeVisible();
		await expect(circleRow(page)).toContainText(member3Name);
		expect(await circleIDsOfMember()).toEqual([...circleIDsBefore, addedCircle.id].sort());

		await page.reload();
		await expect(member.getByText(addedCircle.name, { exact: true })).toBeVisible({ timeout: 20000 });

		await pressCircleOf(page, member);
		await expect(member.getByText(addedCircle.name, { exact: true })).toHaveCount(0);
		await expect(circleRow(page)).not.toContainText(member3Name);
		expect(await circleIDsOfMember()).toEqual(circleIDsBefore);
	});
}

test('a circle is added without a messenger channel unless the administrator asks for one', async ({ page }) => {
	const channelRequests: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('circle_channel_add')) channelRequests.push(request.url());
	});
	await signInToTheCentralPlane(page, `/${exampleCompanySlug}/settings/members`, member1Email);
	await page.getByRole('button', { name: '서클 추가', exact: true }).click({ timeout: 20000 });
	const dialog = page.getByRole('dialog', { name: '서클 추가', exact: true });
	await expect(dialog.getByRole('switch', { name: '전용 채널', exact: true })).not.toBeChecked();
	await dialog.getByLabel('표시 이름', { exact: true }).fill(newCircle.name);
	await dialog.getByLabel('영어 이름', { exact: true }).fill(newCircle.id);
	await dialog.getByRole('button', { name: '저장', exact: true }).click();

	await expect(dialog).toHaveCount(0, { timeout: 20000 });
	await expect(page.getByRole('button', { name: `${newCircle.name} 편집`, exact: true })).toBeVisible();
	expect(channelRequests).toEqual([]);
});
