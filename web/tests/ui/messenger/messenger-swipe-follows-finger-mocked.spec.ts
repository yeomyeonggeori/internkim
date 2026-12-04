import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockDeviceMessenger } from './messenger-device-mock';

const channelID = 'channel-swipe-follows-finger';
const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const author = { id: 'person-author', name: '박예시', email: 'author@example.com' };
const rootText = '글타래를 여는 원글입니다';
const replyText = '글타래 안의 답글입니다';
const laterText = '채널에만 보이는 메시지입니다';
const screenWidth = 390;

const messages = [
	{
		id: 'message-root',
		sender: author,
		text: rootText,
		sentAt: '2026-09-28T01:00:00Z',
		thread: { replyCount: 1, lastReplyAt: '2026-09-28T01:05:00Z', participants: [reader] }
	},
	{ id: 'message-reply', threadRootId: 'message-root', sender: reader, text: replyText, sentAt: '2026-09-28T01:05:00Z' },
	{ id: 'message-later', sender: author, text: laterText, sentAt: '2026-09-28T01:10:00Z' }
];

async function openChannelOnPhone(page: Page) {
	await page.setViewportSize({ width: screenWidth, height: 844 });
	await mockDeviceMessenger(page, reader, [{ id: channelID, name: '스와이프 채널', kind: 'group', myRole: 'member' }], messages);
	await page.goto(`/messenger?channel=${channelID}`);
	await expect(page.getByText(laterText, { exact: true })).toBeVisible();
}

async function openThread(page: Page): Promise<Locator> {
	await page.getByRole('button', { name: /1개 답글/ }).click();
	const thread = page.getByRole('region', { name: '글타래' });
	await expect(thread.getByText(replyText, { exact: true })).toBeVisible();
	return thread;
}

async function touch(start: Locator, type: 'pointerdown' | 'pointermove' | 'pointerup', clientX: number) {
	await start.evaluate(
		(element, event) => {
			const clientY = element.getBoundingClientRect().top + 4;
			element.dispatchEvent(
				new PointerEvent(event.type, { pointerId: 11, pointerType: 'touch', isPrimary: true, clientX: event.clientX, clientY, bubbles: true })
			);
		},
		{ type, clientX }
	);
}

async function dragTo(start: Locator, fromClientX: number, toClientX: number) {
	await touch(start, 'pointerdown', fromClientX);
	const steps = 8;
	for (let step = 1; step <= steps; step++) {
		await touch(start, 'pointermove', fromClientX + ((toClientX - fromClientX) * step) / steps);
		await start.page().waitForTimeout(16);
	}
}

async function leftEdgeOf(locator: Locator): Promise<number> {
	const box = await locator.boundingBox();
	if (box === null) throw new Error('the element has no layout box to measure');
	return box.x;
}

test.describe('a swipe on a phone follows the finger', () => {
	test('the channel list slides in as far as the finger has moved and opens on release', async ({ page }) => {
		await openChannelOnPhone(page);
		const start = page.getByText(laterText, { exact: true });

		await dragTo(start, 4, 124);
		const channelList = page.getByRole('dialog', { name: '채널' });
		await expect(channelList).toBeVisible();
		const width = (await channelList.boundingBox())?.width ?? 0;
		await expect.poll(() => leftEdgeOf(channelList)).toBeCloseTo(-width + 120, 0);
		const overlay = page.locator('[data-slot="sheet-overlay"]');
		await expect.poll(async () => Number(await overlay.evaluate((element) => getComputedStyle(element).opacity))).toBeCloseTo(120 / width, 1);
		const output = process.env.MOBILE_UX_SCREENSHOTS;
		if (output) await page.screenshot({ path: `${output}/channel-list-mid-swipe.png` });

		await touch(start, 'pointerup', 124 + width / 2);
		await expect.poll(() => leftEdgeOf(channelList)).toBeCloseTo(0, 0);
	});

	test('the channel list goes back when the finger lets go early', async ({ page }) => {
		await openChannelOnPhone(page);
		const start = page.getByText(laterText, { exact: true });

		await dragTo(start, 4, 64);
		await touch(start, 'pointerup', 64);

		await expect(page.getByRole('dialog', { name: '채널' })).toHaveCount(0);
	});

	test('the thread slides off over the channel still drawn beneath it', async ({ page }) => {
		await openChannelOnPhone(page);
		const thread = await openThread(page);
		await expect(page.getByText(laterText, { exact: true })).toBeHidden();
		const start = thread.getByText(replyText, { exact: true });
		const channelNamesInHeaders = page.locator('header').getByText('스와이프 채널', { exact: true });
		const channelNamesBeforeSwipe = await channelNamesInHeaders.count();

		await dragTo(start, 20, 140);
		await expect.poll(() => leftEdgeOf(thread)).toBeCloseTo(120, 0);
		await expect(page.getByText(laterText, { exact: true })).toBeVisible();
		const crumbs = page.getByRole('navigation', { name: '글타래' });
		await expect.poll(async () => (await crumbs.boundingBox())?.x ?? 0).toBeGreaterThan(120);
		await expect(channelNamesInHeaders).toHaveCount(channelNamesBeforeSwipe + 1);
		const output = process.env.MOBILE_UX_SCREENSHOTS;
		if (output) await page.screenshot({ path: `${output}/thread-mid-swipe.png` });

		await touch(start, 'pointerup', 300);

		await expect(thread).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/messenger\\?channel=${channelID}$`));
		await expect(page.getByText(laterText, { exact: true })).toBeVisible();
	});

	test('the thread stays open when the finger lets go early', async ({ page }) => {
		await openChannelOnPhone(page);
		const thread = await openThread(page);
		const start = thread.getByText(replyText, { exact: true });

		await dragTo(start, 20, 80);
		await touch(start, 'pointerup', 80);

		await expect.poll(() => leftEdgeOf(thread)).toBeCloseTo(0, 0);
		await expect(page.getByText(laterText, { exact: true })).toBeHidden();
	});
});
