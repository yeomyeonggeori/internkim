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

function fullScreenChannelList(page: Page): Locator {
	return page.locator('[data-messenger-channel-list]');
}

function conversationPaneOf(page: Page): Locator {
	return page.locator('header', { has: page.getByRole('button', { name: '대화 검색' }) }).locator('xpath=..');
}

async function boxOf(locator: Locator) {
	const box = await locator.boundingBox();
	if (box === null) throw new Error('the element has no layout box to measure');
	return box;
}

async function leftEdgeOf(locator: Locator): Promise<number> {
	return (await boxOf(locator)).x;
}

async function topEdgeOf(locator: Locator): Promise<number> {
	return (await boxOf(locator)).y;
}

async function bottomEdgeOf(locator: Locator): Promise<number> {
	const box = await boxOf(locator);
	return box.y + box.height;
}

test.describe('a swipe on a phone follows the finger', () => {
	test('the conversation slides off to reveal the full-screen channel list and opens it on release', async ({ page }) => {
		await openChannelOnPhone(page);
		const start = page.getByText(laterText, { exact: true });
		const channelList = fullScreenChannelList(page);
		const conversationPane = conversationPaneOf(page);
		const composer = page.locator('.app-ask-agent-dock .channel-composer');
		await expect(channelList).toBeHidden();
		await expect(composer).toBeVisible();
		await expect.poll(() => leftEdgeOf(composer)).toBeCloseTo(0, 0);

		await dragTo(start, 4, 124);
		await expect(channelList).toBeVisible();
		await expect.poll(() => leftEdgeOf(conversationPane)).toBeCloseTo(120, 0);
		await expect.poll(() => leftEdgeOf(composer)).toBeCloseTo(0, 0);
		const output = process.env.MOBILE_UX_SCREENSHOTS;
		if (output) await page.screenshot({ path: `${output}/channel-list-mid-swipe.png` });

		await touch(start, 'pointerup', 124 + screenWidth / 2);
		await expect(channelList).toBeVisible();
		await expect(conversationPane).toBeHidden();
		await expect(page).toHaveURL(/\/messenger\/?$/);
		await expect(composer).toBeVisible();
		await expect.poll(() => leftEdgeOf(composer)).toBeCloseTo(0, 0);
		await expect(page.getByRole('combobox', { name: '김인턴에게 요청하기' })).toBeVisible();
	});

	test('the channel list goes back when the finger lets go early', async ({ page }) => {
		await openChannelOnPhone(page);
		const start = page.getByText(laterText, { exact: true });

		await dragTo(start, 4, 64);
		await touch(start, 'pointerup', 64);

		await expect(fullScreenChannelList(page)).toBeHidden();
	});

	test('a channel list swipe whose finger never lifted settles open once the next touch lands past half', async ({ page }) => {
		await openChannelOnPhone(page);
		const start = page.getByText(laterText, { exact: true });
		const channelList = fullScreenChannelList(page);
		const conversationPane = conversationPaneOf(page);

		await dragTo(start, 4, 220);
		await expect(channelList).toBeVisible();
		await tapWithNewFinger(conversationPane);

		await expect(channelList).toBeVisible();
		await expect(conversationPane).toBeHidden();
	});

	test('a channel list swipe whose finger never lifted settles closed short of half, and the next swipe opens it fully', async ({ page }) => {
		await openChannelOnPhone(page);
		const start = page.getByText(laterText, { exact: true });
		const channelList = fullScreenChannelList(page);
		const conversationPane = conversationPaneOf(page);

		await dragTo(start, 4, 64);
		await expect(channelList).toBeVisible();
		await tapWithNewFinger(conversationPane);
		await expect(channelList).toBeHidden();

		await dragTo(start, 4, 124, 16, 13);
		await touch(start, 'pointerup', 124 + screenWidth / 2, 13);
		await expect(channelList).toBeVisible();
		await expect(conversationPane).toBeHidden();
	});

	test('returning to the channel list by swipe or button leaves the composer without focus', async ({ page }) => {
		await openChannelOnPhone(page);
		const composer = page.getByRole('combobox').first();
		await composer.focus();
		await expect(composer).toBeFocused();
		const start = page.getByText(laterText, { exact: true });

		await dragTo(start, 4, 220);
		await touch(start, 'pointerup', 220);
		await expect(fullScreenChannelList(page)).toBeVisible();
		await expect(composer).not.toBeFocused();

		await fullScreenChannelList(page).getByRole('button', { name: '스와이프 채널', exact: true }).click();
		await expect(fullScreenChannelList(page)).toBeHidden();
		await composer.focus();
		await expect(composer).toBeFocused();

		await page.getByRole('button', { name: '채널 목록 열기' }).click();
		await expect(fullScreenChannelList(page)).toBeVisible();
		await expect(composer).not.toBeFocused();
	});

	test('the thread slides off over the channel still drawn beneath it', async ({ page }) => {
		await openChannelOnPhone(page);
		const thread = await openThread(page);
		await expect(page.getByText(laterText, { exact: true })).toBeHidden();
		const composer = page.locator('.app-ask-agent-dock .channel-composer');
		await expect(page.getByRole('combobox', { name: '답글 보내기' })).toBeVisible();
		await expect.poll(() => leftEdgeOf(composer)).toBeCloseTo(0, 0);
		const start = thread.getByText(replyText, { exact: true });
		const channelNamesInHeaders = page.locator('header').getByText('스와이프 채널', { exact: true });
		const channelNamesBeforeSwipe = await channelNamesInHeaders.count();

		await dragTo(start, 20, 140);
		await expect.poll(() => leftEdgeOf(thread)).toBeCloseTo(120, 0);
		await expect.poll(() => leftEdgeOf(composer)).toBeCloseTo(0, 0);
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
		await expect.poll(() => leftEdgeOf(composer)).toBeCloseTo(0, 0);
		await expect(page.getByRole('combobox', { name: '메시지 보내기' })).toBeVisible();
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

	test('the channel list comes back scrolled where it was left, its last channel clear of the fixed composer', async ({ page }) => {
		await page.setViewportSize({ width: screenWidth, height: 640 });
		const manyChannels = Array.from({ length: 24 }, (_, index) => ({
			id: `channel-scroll-${index + 1}`,
			name: `스크롤 채널 ${index + 1}`,
			kind: 'group' as const,
			myRole: 'member' as const
		}));
		await mockDeviceMessenger(page, reader, manyChannels, messages);
		await page.goto('/messenger');
		const list = fullScreenChannelList(page);
		const lastChannel = list.getByRole('button', { name: '스크롤 채널 24', exact: true });
		await expect(lastChannel).toBeVisible();

		await list.locator('[data-page-scroll]').evaluate((scroller) => scroller.scrollTo({ top: scroller.scrollHeight }));
		const bottomWhenLeft = await bottomEdgeOf(lastChannel);
		expect(bottomWhenLeft).toBeLessThanOrEqual(await topEdgeOf(page.locator('.app-ask-agent-dock')));

		await lastChannel.click();
		const start = page.getByText(laterText, { exact: true });
		await expect(start).toBeVisible();
		await dragTo(start, 4, 124);
		await expect.poll(() => bottomEdgeOf(lastChannel)).toBeCloseTo(bottomWhenLeft, 0);

		await touch(start, 'pointerup', 124 + screenWidth / 2);
		await expect(conversationPaneOf(page)).toBeHidden();
		await expect.poll(() => bottomEdgeOf(lastChannel)).toBeCloseTo(bottomWhenLeft, 0);
	});

	test('leaving a channel clears staged attachments and hides the voice-ask button inside a regular channel', async ({ page }) => {
		await openChannelOnPhone(page);
		await expect(page.getByRole('button', { name: '말로 물어보기' })).toHaveCount(0);

		const chooser = page.waitForEvent('filechooser');
		await page.getByRole('button', { name: '파일 첨부' }).click();
		await (await chooser).setFiles({ name: '채널첨부.txt', mimeType: 'text/plain', buffer: Buffer.from('채널 파일') });
		await expect(page.getByText('채널첨부.txt', { exact: true })).toBeVisible();

		await page.getByRole('button', { name: '채널 목록 열기' }).click();
		await expect(fullScreenChannelList(page)).toBeVisible();
		await expect(page.getByRole('combobox', { name: '김인턴에게 요청하기' })).toBeVisible();
		await expect(page.getByText('채널첨부.txt', { exact: true })).toHaveCount(0);
	});
});
