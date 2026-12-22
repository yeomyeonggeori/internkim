import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { mockDeviceMessenger } from './messenger-device-mock';

const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const author = { id: 'person-author', name: '박예시', email: 'author@example.com' };
const pngSignature = [0x89, 0x50, 0x4e, 0x47];
const idleRefreshMilliseconds = 30_000;

const messages = [1, 2, 3, 4, 5, 6].map((number) => ({
	id: `message-${number}`,
	sender: author,
	text: `캡처 문장 ${number}`,
	sentAt: `2026-10-07T01:0${number}:00Z`
}));

function row(page: Page, number: number) {
	return page.locator(`[data-message-id="message-${number}"]`);
}

test('a range chosen by clicks after a right click is saved as a PNG', async ({ page }) => {
	await mockDeviceMessenger(
		page,
		reader,
		[{ id: 'channel-capture', name: '캡처 채널', kind: 'group', myRole: 'member' }],
		messages
	);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-capture');

	await row(page, 3).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '대화 캡처' }).click();

	const bar = page.getByRole('toolbar', { name: '대화 캡처' });
	await expect(bar).toContainText('캡처할 메시지를 누르세요');
	await expect(page.locator('.channel-composer').getByRole('button', { name: '파일 첨부' })).toBeHidden();

	await row(page, 2).click();
	await expect(bar).toContainText('메시지 1개');
	await row(page, 5).click();
	await expect(bar).toContainText('메시지 4개');
	await row(page, 3).click();
	await expect(bar).toContainText('메시지 3개');
	await expect(page.getByRole('menuitem')).toHaveCount(0);

	const download = page.waitForEvent('download');
	await bar.getByRole('button', { name: '저장' }).click();
	const saved = await download;
	expect(saved.suggestedFilename()).toMatch(/\.png$/);
	const bytes = await readFile(await saved.path());
	expect([...bytes.subarray(0, 4)]).toEqual(pngSignature);

	await expect(bar).toBeHidden();
});

test('the conversation stays dimmed outside the chosen range however far it scrolls away', async ({ page }) => {
	const longConversation = Array.from({ length: 120 }, (_, index) => ({
		id: `message-${index + 1}`,
		sender: author,
		text: `긴 대화 문장 ${index + 1}`,
		sentAt: new Date(Date.UTC(2026, 9, 7, 1, index)).toISOString()
	}));
	await mockDeviceMessenger(
		page,
		reader,
		[{ id: 'channel-long-capture', name: '긴 캡처 채널', kind: 'group', myRole: 'member' }],
		longConversation
	);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-long-capture');

	const newest = row(page, 120);
	await newest.click({ button: 'right' });
	await page.getByRole('menuitem', { name: '대화 캡처' }).click();
	await newest.click();
	await expect(page.getByRole('toolbar', { name: '대화 캡처' })).toContainText('메시지 1개');

	const conversation = await page.locator('[data-capture-overlay]').boundingBox();
	if (!conversation) throw new Error('the capture overlay is not on screen');
	await page.mouse.move(conversation.x + conversation.width / 2, conversation.y + conversation.height / 2);
	await expect(async () => {
		await page.mouse.wheel(0, -4000);
		await expect(row(page, 1)).toBeInViewport();
	}).toPass();
	const corner = { x: conversation.x + 4, y: conversation.y + 4 };

	const brightness = async (): Promise<number> => {
		const shot = await page.screenshot({ clip: { x: corner.x, y: corner.y, width: 8, height: 8 } });
		const { channels } = await sharp(shot).stats();
		return channels[0].mean;
	};
	await expect.poll(brightness).toBeLessThan(160);
});

test('a range of a thread, its root and replies, is saved as a PNG', async ({ page }) => {
	const root = {
		id: 'message-root',
		sender: author,
		text: '글타래 원글',
		sentAt: '2026-10-07T02:00:00Z',
		thread: { replyCount: 3, lastReplyAt: '2026-10-07T02:03:00Z', participants: [author] }
	};
	const replies = [1, 2, 3].map((number) => ({
		id: `message-reply-${number}`,
		threadRootId: root.id,
		sender: author,
		text: `글타래 답글 ${number}`,
		sentAt: `2026-10-07T02:0${number}:00Z`
	}));
	await mockDeviceMessenger(
		page,
		reader,
		[{ id: 'channel-thread-capture', name: '글타래 캡처 채널', kind: 'group', myRole: 'member' }],
		[root, ...replies]
	);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-thread-capture');
	await page.getByRole('button', { name: /3개 답글/ }).click();

	const thread = page.getByRole('dialog', { name: '글타래' });
	const threadRow = (messageID: string) => thread.locator(`[data-message-id="${messageID}"]`);
	await threadRow('message-reply-2').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '대화 캡처' }).click();

	const bar = thread.getByRole('toolbar', { name: '대화 캡처' });
	await expect(bar).toContainText('캡처할 메시지를 누르세요');
	await expect(thread.getByRole('button', { name: '파일 첨부' })).toBeHidden();

	await threadRow('message-root').click();
	await threadRow('message-reply-2').click();
	await expect(bar).toContainText('메시지 3개');

	const download = page.waitForEvent('download');
	await bar.getByRole('button', { name: '저장' }).click();
	const saved = await download;
	const bytes = await readFile(await saved.path());
	expect([...bytes.subarray(0, 4)]).toEqual(pngSignature);

	await expect(bar).toBeHidden();
	await expect(thread.getByRole('button', { name: '파일 첨부' })).toBeVisible();
});

test('a chosen range of a thread is kept when a reply arrives', async ({ page }) => {
	await page.clock.install();
	const channelID = 'channel-thread-capture-arrival';
	const root = {
		id: 'message-root',
		sender: author,
		text: '글타래 원글',
		sentAt: '2026-10-07T02:00:00Z',
		thread: { replyCount: 1, lastReplyAt: '2026-10-07T02:01:00Z', participants: [author] }
	};
	const firstReply = {
		id: 'message-reply-1',
		threadRootId: root.id,
		sender: author,
		text: '글타래 답글 1',
		sentAt: '2026-10-07T02:01:00Z'
	};
	const conversation: object[] = [root, firstReply];
	await mockDeviceMessenger(
		page,
		reader,
		[{ id: channelID, name: '글타래 도착 채널', kind: 'group', myRole: 'member' }],
		conversation
	);
	await page.route('**/agent/api/dm**', async (route) => {
		await route.fulfill({
			json: {
				conversationID: channelID,
				currentUserId: reader.id,
				messages: conversation,
				hasMoreBefore: false,
				historyCursor: ''
			}
		});
	});
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/messenger?channel=${channelID}`);
	await page.getByRole('button', { name: /1개 답글/ }).click();

	const thread = page.getByRole('dialog', { name: '글타래' });
	await thread.locator('[data-message-id="message-reply-1"]').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '대화 캡처' }).click();
	const bar = thread.getByRole('toolbar', { name: '대화 캡처' });
	await thread.locator('[data-message-id="message-root"]').click();
	await thread.locator('[data-message-id="message-reply-1"]').click();
	await expect(bar).toContainText('메시지 2개');

	conversation[0] = {
		...root,
		thread: { replyCount: 2, lastReplyAt: '2026-10-07T02:02:00Z', participants: [author] }
	};
	conversation.push({
		id: 'message-reply-2',
		threadRootId: root.id,
		sender: author,
		text: '글타래 답글 2',
		sentAt: '2026-10-07T02:02:00Z'
	});
	await page.clock.fastForward(idleRefreshMilliseconds);

	await expect(thread.locator('[data-message-id="message-reply-2"]')).toBeVisible();
	await expect(bar).toContainText('메시지 2개');
});
