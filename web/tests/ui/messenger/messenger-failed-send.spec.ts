import { expect, test, type Page } from '@playwright/test';
import { mockDeviceMessenger } from './messenger-device-mock';

const channelID = 'channel-failed-send';
const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const idleRefreshMs = 5000;

type Delivery = { failNext: number };

async function mockChannelThatFailsToSend(page: Page, delivery: Delivery): Promise<void> {
	const messages: object[] = [];
	await mockDeviceMessenger(
		page,
		reader,
		[{ id: channelID, name: '전송 채널', kind: 'group', myRole: 'member' }],
		messages
	);
	await page.route('**/agent/api/dm**', async (route) => {
		if (route.request().method() === 'POST') {
			if (delivery.failNext > 0) {
				delivery.failNext--;
				await route.fulfill({ status: 503, body: 'relay unavailable' });
				return;
			}
			const { message } = route.request().postDataJSON() as { message: string };
			messages.push({
				id: `message-${messages.length}`,
				sender: reader,
				text: message,
				sentAt: '2026-09-28T01:05:00Z'
			});
		}
		await route.fulfill({
			json: { conversationID: channelID, currentUserId: reader.id, messages, hasMoreBefore: false, historyCursor: '' }
		});
	});
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/messenger?channel=${channelID}`);
}

async function send(page: Page, composerName: string, written: string): Promise<void> {
	await page.getByRole('combobox', { name: composerName }).fill(written);
	await page.getByRole('button', { name: '보내기' }).click();
}

test('a message that failed to send survives a refresh and sends again', async ({ page }) => {
	await page.clock.install();
	const delivery = { failNext: 1 };
	await mockChannelThatFailsToSend(page, delivery);

	await send(page, '메시지를 입력하세요', '실패할 메시지');

	const failure = page.getByRole('group', { name: '보내지 못했습니다' });
	await expect(failure).toBeVisible();
	await expect(page.getByText('실패할 메시지')).toBeVisible();

	await page.clock.fastForward(idleRefreshMs * 2);
	await expect(failure).toBeVisible();

	await failure.getByRole('button', { name: '다시 전송' }).click();
	await expect(failure).toBeHidden();
	await expect(page.locator('[data-message-id^="message-"]').filter({ hasText: '실패할 메시지' })).toBeVisible();
});

test('deleting a message that failed to send removes it', async ({ page }) => {
	const delivery = { failNext: 1 };
	await mockChannelThatFailsToSend(page, delivery);

	await send(page, '메시지를 입력하세요', '지울 메시지');
	const failure = page.getByRole('group', { name: '보내지 못했습니다' });
	await expect(failure).toBeVisible();

	await failure.getByRole('button', { name: '삭제' }).click();

	await expect(page.getByText('지울 메시지')).toBeHidden();
});
