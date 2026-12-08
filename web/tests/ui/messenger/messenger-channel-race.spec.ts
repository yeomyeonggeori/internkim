import { expect, test } from '@playwright/test';
import { mockDeviceMessenger, type MockConversation } from './messenger-device-mock';

const reader = { id: 'sample-reader', email: 'reader@example.com' };
const channels: MockConversation[] = ['channel-a', 'channel-b', 'channel-c'].map((id) => ({
	id,
	name: id,
	kind: 'group',
	myRole: 'member'
}));
const message = (id: string) => ({
	id,
	sender: { id: 'sample-sender', name: '이샘플' },
	text: id,
	sentAt: '2026-08-05T10:00:00Z'
});

test('an actual empty channel and a failed channel still show their own states', async ({ page }) => {
	await mockDeviceMessenger(page, reader, channels, []);
	await page.route('**/agent/api/dm?*', async (route) => {
		const channelID = new URL(route.request().url()).searchParams.get('channelId');
		if (channelID === 'channel-b') {
			await route.fulfill({ status: 503, body: 'unavailable' });
			return;
		}
		await route.fulfill({
			json: {
				conversationID: channelID,
				currentUserId: reader.id,
				messages: channelID === 'channel-a' ? [message('a-message')] : [],
				hasMoreBefore: false,
				historyCursor: ''
			}
		});
	});
	await page.goto('/messenger?channel=channel-a');
	await expect(page.getByText('a-message')).toBeVisible();
	await page.locator('[data-sidebar="menu-button"]').filter({ hasText: 'channel-b' }).click();
	await expect(page.getByText('김인턴과 연결할 수 없습니다')).toBeVisible();
	await page.locator('[data-sidebar="menu-button"]').filter({ hasText: 'channel-c' }).click();
	await expect(page.getByText('아직 대화가 없습니다')).toBeVisible();
	await page.locator('[data-sidebar="menu-button"]').filter({ hasText: 'channel-a' }).click();
	await expect(page.getByText('a-message')).toBeVisible();
});

test('loading older messages survives a newer refresh of the same channel', async ({ page }) => {
	await mockDeviceMessenger(page, reader, channels, []);
	const recent = Array.from({ length: 50 }, (_, index) => message(`recent-${index}`));
	let olderReadStarted = () => {};
	const olderReadIsStarted = new Promise<void>((resolve) => (olderReadStarted = resolve));
	let releaseOlderRead = () => {};
	const olderReadCanFinish = new Promise<void>((resolve) => (releaseOlderRead = resolve));
	await page.route('**/agent/api/dm?*', async (route) => {
		const before = new URL(route.request().url()).searchParams.get('before');
		if (before === 'older-cursor') {
			olderReadStarted();
			await olderReadCanFinish;
			await route.fulfill({ json: { conversationID: 'channel-a', currentUserId: reader.id, messages: [message('older-message')], hasMoreBefore: false, historyCursor: '' } });
			return;
		}
		await route.fulfill({ json: { conversationID: 'channel-a', currentUserId: reader.id, messages: recent, hasMoreBefore: true, historyCursor: 'older-cursor' } });
	});
	await page.setViewportSize({ width: 1280, height: 700 });
	await page.goto('/messenger?channel=channel-a');
	await expect(page.getByText('recent-49')).toBeVisible();
	await page.locator('.overscroll-y-none').evaluate((element) => {
		element.scrollTop = -element.scrollHeight;
		element.dispatchEvent(new Event('scroll'));
	});
	await olderReadIsStarted;
	await page.clock.install();
	await page.clock.fastForward(5000);
	await expect(page.getByText('recent-49')).toBeVisible();
	releaseOlderRead();
	await expect(page.getByText('older-message')).toBeVisible();
	await expect(page.getByText('recent-49')).toBeVisible();
});
