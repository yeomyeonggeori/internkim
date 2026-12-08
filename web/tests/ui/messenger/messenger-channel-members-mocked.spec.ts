import { expect, test, type Page } from '@playwright/test';
import { mockDeviceMessenger } from './messenger-device-mock';

const channelID = 'channel-members-channel';
const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const memberNames = ['박예시', '최견본', '김샘플', '정예시', '한견본', '오샘플', '윤예시'];

async function openChannel(page: Page) {
	await page.setViewportSize({ width: 1280, height: 800 });
	await mockDeviceMessenger(page, reader, [{
		id: channelID,
		name: '멤버 확인 채널',
		kind: 'group',
		myRole: 'member',
		members: memberNames.map((name, index) => ({ externalID: `person-${index}`, name, role: index === 0 ? 'owner' : 'member' }))
	}], []);
	await page.goto(`/messenger?channel=${channelID}`);
	await expect(page.getByRole('combobox', { name: '메시지를 입력하세요' })).toBeVisible();
}

test('the member count opens channel details with the member list unfolded', async ({ page }) => {
	await openChannel(page);
	await page.getByRole('button', { name: `멤버 ${memberNames.length}명`, exact: true }).click();

	const details = page.getByRole('dialog', { name: '채널 정보' });
	await expect(details).toBeVisible();

	const list = details.getByRole('list', { name: '채널 멤버' });
	await expect(list.getByRole('listitem')).toHaveCount(memberNames.length);
	await expect(list.getByText('박예시', { exact: true })).toBeVisible();

	const toggle = details.getByRole('button', { name: /^채널 멤버/ });
	await expect(toggle).toHaveAttribute('aria-expanded', 'true');
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await expect(list).toBeHidden();
});
