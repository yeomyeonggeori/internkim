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

async function touch(start: Locator, type: 'pointerdown' | 'pointermove' | 'pointerup', clientX: number, pointerId = 11) {
	await start.evaluate(
		(element, event) => {
			const clientY = element.getBoundingClientRect().top + 4;
			element.dispatchEvent(
				new PointerEvent(event.type, { pointerId: event.pointerId, pointerType: 'touch', isPrimary: true, clientX: event.clientX, clientY, bubbles: true })
			);
		},
		{ type, clientX, pointerId }
	);
}

async function dragTo(start: Locator, fromClientX: number, toClientX: number, stepMilliseconds = 16, pointerId = 11) {
	await touch(start, 'pointerdown', fromClientX, pointerId);
	const steps = 8;
	for (let step = 1; step <= steps; step++) {
		await touch(start, 'pointermove', fromClientX + ((toClientX - fromClientX) * step) / steps, pointerId);
		await start.page().waitForTimeout(stepMilliseconds);
	}
}

async function slideSheet(sheet: Locator, across: number, down: number, stepMilliseconds: number) {
	await sheet.evaluate(
		async (element, { across, down, stepMilliseconds }) => {
			const steps = 8;
			const send = (type: string, share: number) => {
				const finger = new Touch({ identifier: 11, target: element, clientX: 280 + across * share, clientY: 300 + down * share });
				const touches = type === 'touchend' ? [] : [finger];
				element.dispatchEvent(new TouchEvent(type, { touches, changedTouches: [finger], bubbles: true, cancelable: true }));
			};
			send('touchstart', 0);
			for (let step = 1; step <= steps; step++) {
				await new Promise((resolve) => setTimeout(resolve, stepMilliseconds));
				send('touchmove', step / steps);
			}
			send('touchend', 1);
		},
		{ across, down, stepMilliseconds }
	);
}

async function tapWithNewFinger(target: Locator) {
	await touch(target, 'pointerdown', 40, 12);
	await touch(target, 'pointerup', 40, 12);
}

async function openChannelListByButton(page: Page): Promise<Locator> {
	await page.getByRole('button', { name: '채널 목록 열기' }).click();
	const channelList = page.getByRole('dialog', { name: '채널' });
	await expect.poll(() => leftEdgeOf(channelList)).toBeCloseTo(0, 0);
	return channelList;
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

	test('a channel list swipe whose finger never lifted settles open once the next touch lands past half', async ({ page }) => {
		await openChannelOnPhone(page);
		const start = page.getByText(laterText, { exact: true });

		await dragTo(start, 4, 220);
		const channelList = page.getByRole('dialog', { name: '채널' });
		await expect(channelList).toBeVisible();
		await tapWithNewFinger(channelList);

		await expect.poll(() => leftEdgeOf(channelList)).toBeCloseTo(0, 0);
	});

	test('a channel list swipe whose finger never lifted settles closed short of half, and the next swipe opens it fully', async ({ page }) => {
		await openChannelOnPhone(page);
		const start = page.getByText(laterText, { exact: true });
		const channelList = page.getByRole('dialog', { name: '채널' });

		await dragTo(start, 4, 64);
		await expect(channelList).toBeVisible();
		await tapWithNewFinger(channelList);
		await expect(channelList).toHaveCount(0);

		await dragTo(start, 4, 124, 16, 13);
		const width = (await channelList.boundingBox())?.width ?? 0;
		await touch(start, 'pointerup', 124 + width / 2, 13);
		await expect.poll(() => leftEdgeOf(channelList)).toBeCloseTo(0, 0);
	});

	test('closing the channel list opened by a swipe leaves the composer without focus', async ({ page }) => {
		await openChannelOnPhone(page);
		const composer = page.getByRole('combobox').first();
		await composer.focus();
		await expect(composer).toBeFocused();
		const start = page.getByText(laterText, { exact: true });

		await dragTo(start, 4, 220);
		await touch(start, 'pointerup', 220);
		const channelList = page.getByRole('dialog', { name: '채널' });
		await expect.poll(() => leftEdgeOf(channelList)).toBeCloseTo(0, 0);
		await page.keyboard.press('Escape');

		await expect(channelList).toHaveCount(0);
		await expect(composer).not.toBeFocused();
	});

	test('closing the channel list opened by its button leaves the composer without focus, and a focused button gets focus back', async ({ page }) => {
		await openChannelOnPhone(page);
		const composer = page.getByRole('combobox').first();
		const trigger = page.getByRole('button', { name: '채널 목록 열기' });
		const channelList = page.getByRole('dialog', { name: '채널' });
		await composer.focus();
		await expect(composer).toBeFocused();

		await trigger.dispatchEvent('click');
		await expect(channelList).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(channelList).toHaveCount(0);
		await expect(composer).not.toBeFocused();

		await trigger.focus();
		await trigger.dispatchEvent('click');
		await expect(channelList).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(channelList).toHaveCount(0);
		await expect(trigger).toBeFocused();
	});

	test('the channel list stays open after a short slow swipe toward its edge', async ({ page }) => {
		await openChannelOnPhone(page);
		const channelList = await openChannelListByButton(page);
		const width = (await channelList.boundingBox())?.width ?? 0;

		await slideSheet(channelList, -width * 0.4, 0, 50);

		await expect.poll(() => leftEdgeOf(channelList)).toBeCloseTo(0, 0);
	});

	test('the channel list closes after a slow swipe past half its width', async ({ page }) => {
		await openChannelOnPhone(page);
		const channelList = await openChannelListByButton(page);
		const width = (await channelList.boundingBox())?.width ?? 0;

		await slideSheet(channelList, -width * 0.6, 0, 50);

		await expect(channelList).toHaveCount(0);
	});

	test('the channel list closes after a quick short flick toward its edge', async ({ page }) => {
		await openChannelOnPhone(page);
		const channelList = await openChannelListByButton(page);

		await slideSheet(channelList, -80, 0, 8);

		await expect(channelList).toHaveCount(0);
	});

	test('the channel list stays open while a finger scrolls it up and down', async ({ page }) => {
		await openChannelOnPhone(page);
		const channelList = await openChannelListByButton(page);

		await slideSheet(channelList, -60, 180, 16);

		await expect.poll(() => leftEdgeOf(channelList)).toBeCloseTo(0, 0);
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
