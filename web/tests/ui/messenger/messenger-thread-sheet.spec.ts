import { expect, test, type Page } from '@playwright/test';
import { mockDeviceMessenger } from './messenger-device-mock';
import { swipeSideways } from './swipe-sideways';
import { insideTheIPhoneApp, invocationsOf, lastBackGestureChoice } from '../support/iphone-app';
import { returnToAppAfterBeingAway } from '../support/return-to-app';

const channelID = 'channel-thread-sheet';
const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const author = { id: 'person-author', name: '박예시', email: 'author@example.com' };
const replyText = '스레드 답글을 드래그해서 복사합니다';

const rootMessage = {
	id: 'message-root',
	sender: author,
	text: '스레드 원글',
	sentAt: '2026-09-28T01:00:00Z',
	thread: { replyCount: 1, lastReplyAt: '2026-09-28T01:05:00Z', participants: [reader] }
};

const replyMessage = {
	id: 'message-reply',
	threadRootId: rootMessage.id,
	sender: reader,
	text: replyText,
	sentAt: '2026-09-28T01:05:00Z',
	attachments: [
		{
			kind: 'image',
			url: 'reply-picture.png',
			source:
				'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
			filename: 'reply-picture.png',
			widthPixels: 120,
			heightPixels: 120
		}
	]
};

const unansweredText = '아직 답글이 없는 메시지입니다';

const unansweredMessage = {
	id: 'message-unanswered',
	sender: author,
	text: unansweredText,
	sentAt: '2026-09-28T01:10:00Z'
};

const pictureMessage = {
	id: 'message-picture',
	sender: author,
	text: '',
	sentAt: '2026-09-28T01:15:00Z',
	attachments: [
		{
			kind: 'image',
			url: 'sample-picture.png',
			source:
				'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
			filename: 'sample-picture.png',
			widthPixels: 120,
			heightPixels: 120
		}
	]
};

function mockThreadChannel(page: Page): Promise<void> {
	return mockDeviceMessenger(
		page,
		reader,
		[{ id: channelID, name: '스레드 채널', kind: 'group', myRole: 'member' }],
		[rootMessage, replyMessage, unansweredMessage, pictureMessage]
	);
}

test.describe('messenger thread sheet', () => {
	test.beforeEach(async ({ page }) => {
		await mockThreadChannel(page);
	});

	test('stays open while text in a thread message is dragged to copy it', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);

		await page.getByRole('button', { name: /1개 답글/ }).click();
		const threadSheet = page.getByRole('dialog', { name: '글타래' });
		const reply = threadSheet.getByText(replyText);
		await expect(reply).toBeVisible();
		await threadSheet.evaluate((sheet) =>
			Promise.all(sheet.getAnimations({ subtree: true }).map((animation) => animation.finished))
		);

		const box = await reply.boundingBox();
		if (box === null) throw new Error('the thread reply has no layout box to drag across');
		await page.mouse.move(box.x + 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 8 });
		await page.mouse.up();

		await expect(threadSheet).toBeVisible();
		await expect(reply).toBeVisible();
		expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toContain('답글을 드래그해서');
	});

	test('opens an empty thread when a message with no replies is clicked', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);

		await page.getByText(unansweredText).click();

		const threadSheet = page.getByRole('dialog', { name: '글타래' });
		await expect(threadSheet).toBeVisible();
		await expect(threadSheet.getByText(unansweredText)).toBeVisible();
	});

	test('going back closes the thread and keeps the conversation open', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
		await page.getByRole('button', { name: /1개 답글/ }).click();
		const threadSheet = page.getByRole('dialog', { name: '글타래' });
		await expect(threadSheet).toBeVisible();

		await page.goBack();

		await expect(threadSheet).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/messenger\\?channel=${channelID}$`));
		await expect(page.getByText(unansweredText)).toBeVisible();
	});

	test('stays open after leaving for another program and coming back', async ({ page }) => {
		await page.clock.install();
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
		await page.getByRole('button', { name: /1개 답글/ }).click();
		const threadSheet = page.getByRole('dialog', { name: '글타래' });
		await expect(threadSheet).toBeVisible();

		const sessionRevalidated = page.waitForResponse((response) => new URL(response.url()).pathname === '/auth/session');
		await returnToAppAfterBeingAway(page);
		await sessionRevalidated;

		await expect(threadSheet).toBeVisible();
		await expect(threadSheet.getByText(replyText)).toBeVisible();
	});

	test('closing the thread leaves no extra step for going back', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
		await page.getByRole('button', { name: /1개 답글/ }).click();
		const threadSheet = page.getByRole('dialog', { name: '글타래' });
		await expect(threadSheet).toBeVisible();

		await page.keyboard.press('Escape');
		await expect(threadSheet).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/messenger\\?channel=${channelID}$`));

		await page.goBack();

		await expect(page).toHaveURL('about:blank');
	});

	test('opens the picture instead of the thread when a picture in a message is clicked', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);

		await page.getByRole('button', { name: 'sample-picture.png' }).click();

		await expect(page.getByRole('dialog')).toHaveCount(1);
		await expect(page.getByRole('dialog', { name: '글타래' })).toHaveCount(0);
	});

	test('Escape closes a picture opened from the thread and keeps the thread open', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);

		await page.getByRole('button', { name: /1개 답글/ }).click();
		const threadSheet = page.getByRole('dialog', { name: '글타래' });
		await threadSheet.getByRole('button', { name: 'reply-picture.png' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(2);

		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(1);
		await expect(threadSheet).toBeVisible();
	});

	test('going back closes a picture and keeps the conversation open', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
		await page.getByRole('button', { name: 'sample-picture.png' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(1);

		await page.goBack();

		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/messenger\\?channel=${channelID}$`));
		await expect(page.getByText(unansweredText)).toBeVisible();
	});

	test('going back closes a picture opened from the thread and keeps the thread open', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
		await page.getByRole('button', { name: /1개 답글/ }).click();
		const threadSheet = page.getByRole('dialog', { name: '글타래' });
		await threadSheet.getByRole('button', { name: 'reply-picture.png' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(2);

		await page.goBack();

		await expect(page.getByRole('dialog')).toHaveCount(1);
		await expect(threadSheet).toBeVisible();
	});

	test('closing a picture leaves no extra step for going back', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
		await page.getByRole('button', { name: 'sample-picture.png' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(1);

		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/messenger\\?channel=${channelID}$`));

		await page.goBack();

		await expect(page).toHaveURL('about:blank');
	});

	test('does not open a thread when text in a timeline message is dragged to select it', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);

		const message = page.getByText(unansweredText);
		const box = await message.boundingBox();
		if (box === null) throw new Error('the timeline message has no layout box to drag across');
		await page.mouse.move(box.x + 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 8 });
		await page.mouse.up();

		await expect(page.getByRole('dialog', { name: '글타래' })).toHaveCount(0);
		expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toContain('답글이 없는');
	});

	test('opens the thread with one click on a message whose text is already selected', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
		const message = page.getByText(unansweredText);
		await message.selectText();
		expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toContain('답글이 없는');

		await message.click();

		await expect(page.getByRole('dialog', { name: '글타래' })).toBeVisible();
	});

	test('opens again when clicked before the browser has finished going back from the closed thread', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
		await page.getByRole('button', { name: /1개 답글/ }).click();
		const threadSheet = page.getByRole('dialog', { name: '글타래' });
		await expect(threadSheet).toBeVisible();
		await page.evaluate(() => {
			const goBack = history.back.bind(history);
			history.back = () => {
				setTimeout(() => {
					goBack();
					window.addEventListener('popstate', () => document.body.setAttribute('data-went-back', ''), { once: true });
				}, 1000);
			};
		});

		await page.keyboard.press('Escape');
		await expect(threadSheet).toHaveCount(0);
		await page.getByText(unansweredText).click();

		await expect(page.locator('body[data-went-back]')).toBeAttached();
		await expect(threadSheet).toBeVisible();
		await expect(threadSheet.getByText(unansweredText)).toBeVisible();

		await page.goBack();

		await expect(threadSheet).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`/messenger\\?channel=${channelID}$`));
	});
});

test.describe('messenger thread sheet on a touch screen', () => {
	test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

	test.beforeEach(async ({ page }) => {
		await mockThreadChannel(page);
	});

	test('a half-second hold on a message opens its menu', async ({ page }) => {
		await page.goto(`/messenger?channel=${channelID}`);
		const box = await page.getByText(unansweredText).boundingBox();
		if (!box) throw new Error('the message has no box to press');
		const session = await page.context().newCDPSession(page);
		await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
		await page.waitForTimeout(500);

		await expect(page.getByRole('menu')).toBeVisible({ timeout: 100 });
		await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	});

	async function touchCentre(page: Page, text: string, holdMilliseconds: number): Promise<void> {
		const box = await page.getByText(text, { exact: true }).boundingBox();
		if (!box) throw new Error(`the message ${text} has no box to press`);
		const session = await page.context().newCDPSession(page);
		await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
		await page.waitForTimeout(holdMilliseconds);
		await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	}

	test('holding a second message leaves only its menu open', async ({ page }) => {
		await page.goto(`/messenger?channel=${channelID}`);
		await touchCentre(page, unansweredText, 600);
		await expect(page.getByRole('menu')).toHaveCount(1);

		await touchCentre(page, '스레드 원글', 600);

		await expect(page.getByRole('menu')).toHaveCount(1);
	});

	test('a tap outside an open message menu only closes the menu', async ({ page }) => {
		await page.goto(`/messenger?channel=${channelID}`);
		await touchCentre(page, unansweredText, 600);
		await expect(page.getByRole('menu')).toBeVisible();

		await touchCentre(page, '스레드 원글', 50);

		await expect(page.getByRole('menu')).toHaveCount(0);
		await expect(page.getByText(replyText)).toBeHidden();
		await expect(page.getByRole('dialog', { name: '글타래' })).toHaveCount(0);
	});

	test('keeps a long press for the message menu instead of text selection', async ({ page }) => {
		await page.goto(`/messenger?channel=${channelID}`);

		const reply = page.getByText(replyText);
		await page.getByRole('button', { name: /1개 답글/ }).click();
		await expect(reply).toBeVisible();

		expect(await reply.evaluate((element) => getComputedStyle(element).userSelect)).toBe('none');
	});
});

test.describe('messenger thread on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test.beforeEach(async ({ page }) => {
		await mockThreadChannel(page);
		await page.goto(`/messenger?channel=${channelID}`);
		await page.getByRole('button', { name: /1개 답글/ }).click();
	});

	test('opens in place of the conversation above the app navigation', async ({ page }) => {
		const crumbs = page.getByRole('navigation', { name: '글타래' });
		await expect(crumbs.getByRole('button', { name: '스레드 채널' })).toBeVisible();
		await expect(crumbs.getByText('글타래')).toHaveAttribute('aria-current', 'page');
		await expect(page.getByText(replyText)).toBeVisible();
		await expect(page.getByText(unansweredText)).toBeHidden();
		await expect(page.getByRole('dialog', { name: '글타래' })).toHaveCount(0);

		const composer = await page.getByRole('combobox', { name: '답글을 입력하세요' }).boundingBox();
		const navigation = await page.locator('.internkim-app-mobile-navigation').boundingBox();
		if (composer === null || navigation === null) throw new Error('the thread composer or the app navigation has no layout box');
		expect(composer.y + composer.height).toBeLessThanOrEqual(navigation.y);
	});

	for (const way of ['스레드 닫기', '스레드 채널']) {
		test(`${way} returns to the conversation and leaves no extra step for going back`, async ({ page }) => {
			await page.getByRole('button', { name: way, exact: true }).click();

			await expect(page.getByText(unansweredText)).toBeVisible();
			await expect(page.getByRole('navigation', { name: '글타래' })).toHaveCount(0);
			await expect(page).toHaveURL(new RegExp(`/messenger\\?channel=${channelID}$`));

			await page.goBack();
			await expect(page).toHaveURL('about:blank');
		});
	}

	test('a swipe to the right keeps the thread instead of opening the channel list', async ({ page }) => {
		await swipeSideways(page.getByText(replyText), 2, 160);
		await page.waitForTimeout(300);

		await expect(page.getByRole('dialog', { name: '채널' })).toHaveCount(0);
		await expect(page.getByRole('navigation', { name: '글타래' })).toBeVisible();
	});

	test('going back returns to the conversation', async ({ page }) => {
		await page.goBack();

		await expect(page.getByText(unansweredText)).toBeVisible();
		await expect(page.getByRole('navigation', { name: '글타래' })).toHaveCount(0);
	});

	test('going forward after going back keeps the header on the conversation it shows', async ({ page }) => {
		await page.goBack();
		await expect(page.getByText(unansweredText)).toBeVisible();

		await page.goForward();

		await expect(page.getByText(unansweredText)).toBeVisible();
		await expect(page.getByRole('navigation', { name: '글타래' })).toHaveCount(0);
	});

	test('the messenger tab returns to the same conversation', async ({ page }) => {
		await page.locator('.internkim-app-mobile-navigation').getByRole('link', { name: '메신저' }).click();

		await expect(page.getByText(unansweredText)).toBeVisible();
		await expect(page.getByRole('navigation', { name: '글타래' })).toHaveCount(0);
	});
});

test.describe('messenger thread in the iPhone app', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('leaves the swipe that closes an open thread to the page', async ({ page }) => {
		await insideTheIPhoneApp(page);
		await mockThreadChannel(page);
		await page.goto(`/messenger?channel=${channelID}`);
		await expect.poll(() => lastBackGestureChoice(page)).toBe(false);
		const choicesBeforeOpening = (await invocationsOf(page, 'plugin:back-gesture|apply')).length;

		await page.getByRole('button', { name: /1개 답글/ }).click();
		await expect(page.getByRole('navigation', { name: '글타래' })).toBeVisible();
		await expect.poll(async () => (await invocationsOf(page, 'plugin:back-gesture|apply')).length).toBeGreaterThan(choicesBeforeOpening);
		await expect.poll(() => lastBackGestureChoice(page)).toBe(false);

		await page.goBack();
		await expect(page.getByRole('navigation', { name: '글타래' })).toHaveCount(0);
		await expect.poll(() => lastBackGestureChoice(page)).toBe(false);
	});

	test('turns on the edge swipe that closes a picture opened from an open thread', async ({ page }) => {
		await insideTheIPhoneApp(page);
		await mockThreadChannel(page);
		await page.goto(`/messenger?channel=${channelID}`);
		await page.getByRole('button', { name: /1개 답글/ }).click();
		await expect(page.getByRole('navigation', { name: '글타래' })).toBeVisible();
		await expect.poll(() => lastBackGestureChoice(page)).toBe(false);

		await page.getByRole('button', { name: 'reply-picture.png' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(1);
		await expect.poll(() => lastBackGestureChoice(page)).toBe(true);

		await page.goBack();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page.getByRole('navigation', { name: '글타래' })).toBeVisible();
		await expect.poll(() => lastBackGestureChoice(page)).toBe(false);
	});

	test('turns on the edge swipe that closes an open picture', async ({ page }) => {
		await insideTheIPhoneApp(page);
		await mockThreadChannel(page);
		await page.goto(`/messenger?channel=${channelID}`);
		await expect.poll(() => lastBackGestureChoice(page)).toBe(false);

		await page.getByRole('button', { name: 'sample-picture.png' }).click();
		await expect(page.getByRole('dialog')).toHaveCount(1);
		await expect.poll(() => lastBackGestureChoice(page)).toBe(true);

		await page.goBack();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect.poll(() => lastBackGestureChoice(page)).toBe(false);
	});
});
