import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectTouchTarget } from '../support/touch-target';
import { mockDeviceMessenger } from './messenger-device-mock';
import { swipeSideways } from './swipe-sideways';
import { everyPhoneScreen, narrowestWidth, smallBreakpointWidth } from '../support/screen-widths';

for (const viewport of [{ width: 320, height: 760 }, { width: 568, height: 320 }, { width: 1280, height: 800 }]) {
	test(`copy toasts keep their position and stack at ${viewport.width}px`, async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.clock.install();
		await openConversation(page, viewport.width, viewport.height);
		for (let copied = 1; copied <= 3; copied++) await copyTheMessage(page);
		const toaster = page.locator('[data-sonner-toaster]');
		await expect(toaster).toHaveAttribute('data-y-position', viewport.width < smallBreakpointWidth ? 'top' : 'bottom');
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(3);
		const front = page.locator('[data-sonner-toast][data-front="true"]');
		await expect(front).toBeVisible();
		await expect(front).toHaveText('복사했습니다.');
		await expect(front).toHaveCSS('padding', '16px');
		await expect(front).toHaveCSS('font-size', '13px');
		await expect(front.locator('[data-close-button]')).toHaveCount(0);
		if (viewport.width < smallBreakpointWidth) {
			await expect.poll(async () => (await front.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(15.5);
			const box = await front.boundingBox();
			expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
			await page.getByRole('button', { name: '채널 목록 열기' }).dispatchEvent('click');
			await expect(page.locator('[data-messenger-channel-list]')).toBeVisible();
			expect(await front.evaluate(element => { const rect = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)); })).toBe(true);
			const output = process.env.MOBILE_UX_SCREENSHOTS;
			if (output) await page.screenshot({ path: `${output}/toast-${viewport.width}.png` });
			await page.locator('[data-messenger-channel-list]').getByRole('button', { name: '모바일 화면에서 긴 채널 이름도 안전하게 표시하는 대화', exact: true }).click();
			await expect(page.locator('[data-messenger-channel-list]')).toBeHidden();
			if (viewport.width === narrowestWidth) {
				await copyTheMessage(page);
				await page.getByRole('combobox', { name: '메시지 보내기' }).focus();
				await page.evaluate(() => {
					const viewport = window.visualViewport!;
					Object.defineProperties(viewport, { height: { configurable: true, get: () => 440 }, offsetTop: { configurable: true, get: () => 24 } });
					viewport.dispatchEvent(new Event('resize'));
				});
				await expect.poll(async () => (await front.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(39.5);
				expect((await front.boundingBox())!.y + (await front.boundingBox())!.height).toBeLessThanOrEqual(464);
				if (output) await page.screenshot({ path: `${output}/toast-keyboard-320.png` });
			}
		}
		await expectNoHorizontalOverflow(page);
	});
}

async function copyTheMessage(page: Page) {
	await page.getByText(conversationMessage, { exact: true }).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '내용 복사' }).click();
	await expect(page.getByRole('menu')).toHaveCount(0);
}

const channelID = 'mobile-ux-channel';
const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const conversationMessage = '사무실 문 앞에 퀵 하나 왔습니다. 챙겨주세요.';
const author = { id: 'person-author', name: '박예시', email: 'author@example.com' };

async function openConversation(page: Page, width: number, height = 760) {
	await page.setViewportSize({ width, height });
	await mockDeviceMessenger(page, reader, [{
		id: channelID,
		name: '모바일 화면에서 긴 채널 이름도 안전하게 표시하는 대화',
		kind: 'group',
		myRole: 'member',
		members: [{ externalID: author.id, name: author.name, role: 'member' }]
	}], [{
		id: 'mobile-ux-message', sender: author,
		text: conversationMessage,
		sentAt: '2026-09-28T01:00:00Z'
	}]);
	await page.goto(`/messenger?channel=${channelID}`);
	await expect(page.getByRole('combobox', { name: '메시지 보내기' })).toBeVisible();
}

function shownComposer(page: Page): Locator {
	return page.locator('.channel-composer').filter({ visible: true });
}

async function expectNoHorizontalOverflow(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
		page.viewportSize()?.width ?? 0
	);
}

for (const width of everyPhoneScreen) {
	test(`mobile attachment and selected text formatting fit ${width}px`, async ({ page }) => {
		await openConversation(page, width);
		await expect(page.locator('.internkim-app-header')).toBeHidden();
		const composer = page.getByRole('combobox', { name: '메시지 보내기' });
		const attachment = page.getByRole('button', { name: '파일 첨부' });
		await expectTouchTarget(attachment);
		expect(await attachment.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
		const pill = await shownComposer(page).locator('.composer-input').evaluate((element) => ({ radius: parseFloat(getComputedStyle(element).borderRadius), height: element.getBoundingClientRect().height }));
		expect(pill.height).toBe(44);
		expect(pill.radius).toBeGreaterThanOrEqual(pill.height / 2);
		expect(await shownComposer(page).locator('.composer-input').evaluate((element) => getComputedStyle(element).backgroundColor)).not.toMatch(/^rgba\(.*, 0\)$|transparent/);
		const placeholderCenter = await shownComposer(page).locator('.composer-input [data-slot="input-group-control"] > span').evaluate((element) => { const box = element.getBoundingClientRect(); return box.top + box.height / 2; });
		const attachmentBox = await attachment.boundingBox();
		expect(Math.abs((attachmentBox?.y ?? 0) + (attachmentBox?.height ?? 0) / 2 - placeholderCenter)).toBeLessThanOrEqual(1);
		await expect(page.getByRole('button', { name: '이모지 넣기' })).toBeHidden();
		await expect(page.getByRole('button', { name: '서식 표시' })).toBeHidden();
		await expectTouchTarget(page.getByRole('button', { name: '채널 목록 열기' }));
		await expectTouchTarget(page.getByRole('button', { name: '채널 정보' }));
		await expect(page.getByRole('button', { name: '보내기', exact: true })).toBeHidden();
		expect((await composer.boundingBox())?.height).toBeLessThanOrEqual(48);
		await expectNoHorizontalOverflow(page);
		const directory = process.env.MOBILE_UX_SCREENSHOTS;
		if (directory) await page.screenshot({ path: `${directory}/after-${width}.png` });

		const chooser = page.waitForEvent('filechooser');
		await attachment.click();
		await (await chooser).setFiles({ name: '검토.txt', mimeType: 'text/plain', buffer: Buffer.from('검토') });
		await expect(page.getByText('검토.txt', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: '첨부 제거' }).click();
		await composer.fill('앞😀뒤 한글 문장');
		await composer.focus();
		await selectText(composer, 5, 7);
		const formatting = page.getByRole('dialog', { name: '선택한 텍스트 서식' });
		await expect(formatting).toBeVisible();
		await expectTouchTarget(page.getByRole('button', { name: '굵게', exact: true }));
		await expectNoHorizontalOverflow(page);
		await page.mouse.move(0, 0);
		await expect(page.getByRole('tooltip')).toBeHidden();
		if (directory) await page.screenshot({ path: `${directory}/after-selection-${width}.png` });
		await page.getByRole('button', { name: '굵게', exact: true }).click();
		await expect(composer.locator('strong')).toHaveText('한글');
		await expect(composer).toHaveText('앞😀뒤 한글 문장');
		await expect(composer).toBeFocused();
		await expect(formatting).toBeVisible();
		await page.getByRole('button', { name: '서식 지우기', exact: true }).click();
		await expect(composer.locator('strong')).toHaveCount(0);
		await expect(composer).toHaveText('앞😀뒤 한글 문장');
		await selectText(composer, 1, 3);
		await page.getByRole('button', { name: '기울임', exact: true }).click();
		await expect(composer.locator('em')).toHaveText('😀');
		await expect(composer).toHaveText('앞😀뒤 한글 문장');
		await selectText(composer, 0, 0);
		await expect(formatting).toBeHidden();
		const sent: string[] = [];
		await page.route('**/agent/api/dm**', async route => {
			if (route.request().method() === 'POST') sent.push(route.request().postDataJSON().message);
			await route.fulfill({ json: { conversationID: channelID, currentUserId: reader.id, messages: [], hasMoreBefore: false, historyCursor: '' } });
		});
		await page.getByRole('button', { name: '보내기', exact: true }).click();
		await expect.poll(() => sent).toEqual(['앞*😀*뒤 한글 문장']);
		await expect(composer).toHaveText('');
		await composer.fill('여러 줄의 메시지를 입력합니다.\n'.repeat(20));
		expect((await composer.boundingBox())?.height).toBeLessThanOrEqual(160);
		await expectTouchTarget(page.getByRole('button', { name: '보내기', exact: true }));
	});
}

test('a keyboard selecting the syllable it is composing never opens the formatting', async ({ page }) => {
	await openConversation(page, narrowestWidth);
	const composer = page.getByRole('combobox', { name: '메시지 보내기' });
	const formatting = page.getByRole('dialog', { name: '선택한 텍스트 서식' });
	const keyboard = await page.context().newCDPSession(page);
	await composer.focus();
	for (const [syllable, written] of [[['ㅇ', '아', '안'], '안'], [['ㄴ', '녀', '녕'], '안녕']] as const) {
		for (const text of syllable) {
			await keyboard.send('Input.imeSetComposition', { text, selectionStart: 0, selectionEnd: text.length });
		}
		await expect(composer).toHaveText(written);
		await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
		await expect(formatting).toHaveCount(0);
		await keyboard.send('Input.insertText', { text: syllable[2] });
	}
	await expect(composer).toHaveText('안녕');
	await expect(formatting).toHaveCount(0);
	await selectText(composer, 0, 2);
	await expect(formatting).toBeVisible();
});

test('tapping attach while typing closes the keyboard before the picker and keeps the draft', async ({ page }) => {
	await openConversation(page, narrowestWidth);
	const composer = page.getByRole('combobox', { name: '메시지 보내기' });
	await composer.fill('첨부하기 전에 쓰던 글');
	await composer.focus();
	const chooser = page.waitForEvent('filechooser');
	await page.getByRole('button', { name: '파일 첨부' }).click();
	await chooser;
	await expect(composer).not.toBeFocused();
	await expect(composer).toHaveText('첨부하기 전에 쓰던 글');
});

test('the More page changes the theme and follows the system again', async ({ page }) => {
	await openConversation(page, 390);
	await page.locator('.internkim-app-mobile-navigation').getByRole('link', { name: '더보기', exact: true }).click();
	const main = page.getByRole('main');
	await expect(main.getByRole('button', { name: '새로고침' })).toBeVisible();
	await expect(main.getByRole('button', { name: '언어 변경' })).toBeVisible();
	await main.getByRole('button', { name: '테마 변경' }).click();
	await page.getByRole('menuitemradio', { name: '다크' }).click();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await main.getByRole('button', { name: '테마 변경' }).click();
	await page.getByRole('menuitemradio', { name: '시스템' }).click();
	await expect(page.locator('html')).not.toHaveClass(/dark/);
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect(page.locator('html')).toHaveClass(/dark/);
});

test('landscape keeps navigation below the composer', async ({ page }) => {
	await openConversation(page, 568, 320);
	const composer = await shownComposer(page).boundingBox();
	const navigation = await page.locator('.internkim-app-mobile-navigation').boundingBox();
	expect(composer && navigation && composer.y + composer.height <= navigation.y).toBe(true);
	await expectComposerGap(page);
	await page.evaluate(() => {
		const viewport = window.visualViewport!;
		Object.defineProperties(viewport, { height: { configurable: true, value: 220 }, offsetTop: { configurable: true, value: 12 } });
		viewport.dispatchEvent(new Event('resize'));
	});
	await expectComposerGap(page);
	await expectNoHorizontalOverflow(page);
	if (process.env.MOBILE_UX_SCREENSHOTS) {
		await page.screenshot({ path: `${process.env.MOBILE_UX_SCREENSHOTS}/after-landscape.png` });
	}
});

test('desktop retains its global header and direct composer tools', async ({ page }) => {
	await openConversation(page, 1280, 800);
	await expect(page.locator('.internkim-app-header')).toBeVisible();
	await expect(page.locator('.internkim-app-mobile-navigation')).toBeHidden();
	await expect(shownComposer(page).getByRole('button', { name: '파일 첨부' })).toBeVisible();
	await expect(page.getByRole('button', { name: '서식 표시' })).toBeVisible();
	await expectNoHorizontalOverflow(page);
	if (process.env.MOBILE_UX_SCREENSHOTS) {
		await page.screenshot({ path: `${process.env.MOBILE_UX_SCREENSHOTS}/after-desktop.png` });
	}
});

test('software keyboard viewport and bottom safe area keep the composer reachable', async ({ page }) => {
	await openConversation(page, 390);
	await expectComposerGap(page);
	await page.getByRole('combobox', { name: '메시지 보내기' }).focus();
	await page.evaluate(() => {
		const viewport = window.visualViewport;
		if (!viewport) throw new Error('This browser must support visualViewport');
		document.documentElement.style.setProperty('--app-safe-bottom', '34px');
		Object.defineProperty(viewport, 'height', { configurable: true, value: 440 });
		Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 24 });
		viewport.dispatchEvent(new Event('resize'));
	});
	const navigation = page.locator('.internkim-app-mobile-navigation');
	const input = shownComposer(page).locator('.composer-input');
	await expect(navigation).toBeHidden();
	await expect.poll(async () => {
		const inputBounds = await input.boundingBox();
		return inputBounds ? 464 - inputBounds.y - inputBounds.height : -1;
	}).toBeGreaterThanOrEqual(0);
	await expect.poll(async () => {
		const inputBounds = await input.boundingBox();
		return inputBounds ? 464 - inputBounds.y - inputBounds.height : Infinity;
	}).toBeLessThanOrEqual(8.5);
	await expectTouchTarget(page.getByRole('button', { name: '파일 첨부' }));
	await page.evaluate(() => {
		const viewport = window.visualViewport!;
		Object.defineProperties(viewport, { height: { configurable: true, value: 760 }, offsetTop: { configurable: true, value: 0 } });
		viewport.dispatchEvent(new Event('resize'));
	});
	await expect(navigation).toBeVisible();
	await expectComposerGap(page);
	await expect(navigation).toHaveCSS('height', '84px');
	await page.evaluate(() => {
		const viewport = window.visualViewport;
		if (!viewport) throw new Error('This browser must support visualViewport');
		Object.defineProperty(viewport, 'scale', { configurable: true, value: 2 });
		viewport.dispatchEvent(new Event('resize'));
	});
	expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--app-viewport-height'))).toBe('');
});

async function expectComposerGap(page: Page): Promise<void> {
	await expect.poll(async () => {
		const form = await shownComposer(page).boundingBox();
		const input = await shownComposer(page).locator('.composer-input').boundingBox();
		const navigation = await page.locator('.internkim-app-mobile-navigation').boundingBox();
		if (!form || !input || !navigation) return Infinity;
		const above = input.y - form.y;
		const below = navigation.y - input.y - input.height;
		return Math.abs(above - below);
	}).toBeLessThanOrEqual(1);
}

async function selectText(composer: Locator, start: number, end: number): Promise<void> {
	await composer.focus();
	await composer.evaluate((element, { start, end }) => {
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		const nodes: Text[] = [];
		while (walker.nextNode()) nodes.push(walker.currentNode as Text);
		const boundary = (offset: number): [Text, number] => {
			for (const node of nodes) {
				if (offset <= node.length) return [node, offset];
				offset -= node.length;
			}
			throw new Error('Selection exceeds the editor text');
		};
		const range = document.createRange();
		range.setStart(...boundary(start));
		range.setEnd(...boundary(end));
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
		document.dispatchEvent(new Event('selectionchange'));
	}, { start, end });
}

test.describe('the keyboard on a touch screen', () => {
	test.use({ hasTouch: true });

	const thread = (page: Page) => page.getByRole('region', { name: '글타래' });
	const composerHasFocus = (page: Page) =>
		page.evaluate(() => document.activeElement?.getAttribute('aria-label') === '메시지 보내기');

	async function setVisibleHeight(page: Page, height: number): Promise<void> {
		await page.evaluate((visibleHeight) => {
			const viewport = window.visualViewport;
			if (!viewport) throw new Error('This browser must support visualViewport');
			Object.defineProperty(viewport, 'height', { configurable: true, value: visibleHeight });
			viewport.dispatchEvent(new Event('resize'));
		}, height);
	}

	test('a message tapped while the composer keeps its cursor without a keyboard opens its thread', async ({ page }) => {
		await openConversation(page, 390);
		await page.getByRole('combobox', { name: '메시지 보내기' }).focus();
		const fullHeight = await page.evaluate(() => window.innerHeight);
		await setVisibleHeight(page, 440);
		await expect(page.locator('.internkim-app-mobile-navigation')).toBeHidden();
		await setVisibleHeight(page, fullHeight);
		await expect(page.locator('.internkim-app-mobile-navigation')).toBeVisible();
		expect(await composerHasFocus(page)).toBe(true);

		await page.getByText(conversationMessage, { exact: true }).tap();

		await expect(thread(page)).toBeVisible();
	});

	test('a message tapped while typing closes the keyboard instead of opening its thread', async ({ page }) => {
		await openConversation(page, 390);
		await page.getByRole('combobox', { name: '메시지 보내기' }).focus();
		await setVisibleHeight(page, 440);
		await expect(page.locator('.internkim-app-mobile-navigation')).toBeHidden();
		expect(await composerHasFocus(page)).toBe(true);

		await page.getByText(conversationMessage, { exact: true }).tap();

		expect(await composerHasFocus(page)).toBe(false);
		await expect(thread(page)).toHaveCount(0);

		await page.getByText(conversationMessage, { exact: true }).tap();

		await expect(thread(page)).toBeVisible();
	});

	test('a tap where the send button will appear leaves the keyboard open', async ({ page }) => {
		await openConversation(page, 390);
		await page.getByRole('combobox', { name: '메시지 보내기' }).tap();
		expect(await composerHasFocus(page)).toBe(true);
		await expect(page.locator('.internkim-app-mobile-navigation')).toBeHidden();
		await expect(page.getByRole('button', { name: '보내기', exact: true })).toBeHidden();
		const box = await shownComposer(page).locator('.composer-send-end').boundingBox();
		if (!box) throw new Error('the place for the send button is not on screen');

		await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);

		expect(await composerHasFocus(page)).toBe(true);
	});

	test('sending with a tap keeps the keyboard open where cancelling a pointerdown does not', async ({ page }) => {
		await ignoreCancelledPointerDownsAsIPhonesDo(page);
		await openConversation(page, 390);
		const composer = page.getByRole('combobox', { name: '메시지 보내기' });
		await composer.tap();
		await page.keyboard.type('키보드 유지 확인');

		await page.getByRole('button', { name: '보내기', exact: true }).tap();

		await expect(composer).toHaveText('');
		expect(await composerHasFocus(page)).toBe(true);
	});

	test('the attach button is pressed while the keyboard is still open, then closes it for the picker', async ({ page }) => {
		await ignoreCancelledPointerDownsAsIPhonesDo(page);
		await openConversation(page, 390);
		const composer = page.getByRole('combobox', { name: '메시지 보내기' });
		await composer.tap();
		await page.keyboard.type('첨부 확인');
		const attachment = page.getByRole('button', { name: '파일 첨부' });
		const wasTypingWhenPressed = attachment.evaluate(
			(button) =>
				new Promise<boolean>((resolve) => {
					button.addEventListener('click', () => resolve(document.activeElement?.getAttribute('role') === 'combobox'), { capture: true, once: true });
				})
		);
		const chooser = page.waitForEvent('filechooser');

		await attachment.tap();

		expect(await wasTypingWhenPressed).toBe(true);
		await chooser;
		await expect(composer).not.toBeFocused();
		await expect(composer).toHaveText('첨부 확인');
	});

	test('a tap just outside the send button neither sends nor closes the keyboard', async ({ page }) => {
		await ignoreCancelledPointerDownsAsIPhonesDo(page);
		await pressTheButtonBesideATapAsIPhonesDo(page);
		await openConversation(page, 390);
		const composer = page.getByRole('combobox', { name: '메시지 보내기' });
		await composer.tap();
		await page.keyboard.type('옆을 눌렀다');
		const sendButton = page.getByRole('button', { name: '보내기', exact: true });
		await expect(page.getByRole('navigation', { name: '앱' })).toBeHidden();
		await sendButton.tap({ trial: true });
		const button = await sendButton.boundingBox();
		if (!button) throw new Error('the send button is not on screen');
		const centerX = button.x + button.width / 2;
		const centerY = button.y + button.height / 2;
		const justOutside = 10;

		for (const [x, y] of [
			[button.x + button.width + justOutside, centerY],
			[centerX, button.y - justOutside],
			[centerX, button.y + button.height + justOutside]
		]) {
			await page.touchscreen.tap(x, y);
			expect(await composerHasFocus(page)).toBe(true);
			await expect(composer).toHaveText('옆을 눌렀다');
		}
	});

	test('dragging the conversation back toward older messages closes the keyboard', async ({ page }) => {
		await openConversation(page, 390);
		await page.getByRole('combobox', { name: '메시지 보내기' }).focus();

		await dragConversation(page, [300, 400]);
		expect(await composerHasFocus(page)).toBe(true);

		await dragConversation(page, [300, 440]);
		expect(await composerHasFocus(page)).toBe(false);
	});

	test('the phone app hides the keyboard accessory bar only while the composer is in use', async ({ page }) => {
		await insideThePhoneApp(page);
		await openConversation(page, 390);

		await page.getByRole('combobox', { name: '메시지 보내기' }).focus();
		await expect.poll(() => accessoryBarChoices(page)).toEqual([false]);

		await page.evaluate(() => {
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		});
		await expect.poll(() => accessoryBarChoices(page)).toEqual([false, true]);
	});

	test('the phone app taps back on every composer tap, the attach button and a sent message', async ({ page }) => {
		await insideThePhoneApp(page);
		await openConversation(page, 390);
		const composer = page.getByRole('combobox', { name: '메시지 보내기' });

		await composer.tap();
		await expect.poll(() => hapticsFelt(page)).toBe(1);
		await composer.tap();
		await expect.poll(() => hapticsFelt(page)).toBe(2);
		await page.keyboard.type('햅틱 확인');
		await page.getByRole('button', { name: '보내기', exact: true }).tap();
		await expect.poll(() => hapticsFelt(page)).toBe(3);
		await page.getByRole('button', { name: '파일 첨부' }).tap();
		await expect.poll(() => hapticsFelt(page)).toBe(4);
	});
});

async function ignoreCancelledPointerDownsAsIPhonesDo(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.addEventListener('pointerdown', (event) => Reflect.set(event, 'preventDefault', () => {}), true);
	});
}

async function pressTheButtonBesideATapAsIPhonesDo(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.addEventListener('touchend', (event) => {
			if (event.defaultPrevented || !(event.target instanceof Element) || event.target.closest('button')) return;
			event.target.closest('[data-slot="input-group-addon"]')?.querySelector('button')?.click();
		});
	});
}

async function insideThePhoneApp(page: Page) {
	await page.addInitScript(() => {
		const felt: string[] = [];
		const accessoryBarShown: boolean[] = [];
		Reflect.set(window, 'hapticsFelt', felt);
		Reflect.set(window, 'accessoryBarShown', accessoryBarShown);
		Reflect.set(window, 'isTauri', true);
		Reflect.set(window, '__TAURI_OS_PLUGIN_INTERNALS__', { platform: 'ios' });
		Reflect.set(window, '__TAURI_INTERNALS__', {
			invoke: async (command: string, args: { isShown?: boolean } = {}) => {
				if (command.startsWith('plugin:haptics|')) felt.push(command);
				if (command === 'plugin:keyboard|set_accessory_bar' && typeof args.isShown === 'boolean') accessoryBarShown.push(args.isShown);
				return null;
			},
			transformCallback: () => 0
		});
	});
}

async function accessoryBarChoices(page: Page): Promise<boolean[]> {
	return page.evaluate(() => {
		const recorded: unknown = Reflect.get(window, 'accessoryBarShown');
		return Array.isArray(recorded) ? recorded.filter((choice): choice is boolean => typeof choice === 'boolean') : [];
	});
}

async function hapticsFelt(page: Page): Promise<number> {
	return page.evaluate(() => (Reflect.get(window, 'hapticsFelt') as string[]).length);
}

async function dragConversation(page: Page, clientYs: number[]) {
	await page.getByText(conversationMessage, { exact: true }).evaluate((message, path) => {
		let scroller: Element | null = message;
		while (scroller && getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement;
		if (!scroller) throw new Error('the message is not inside a scrolling conversation');
		const target = scroller;
		const at = (clientY: number) => [new Touch({ identifier: 1, target, clientX: 100, clientY })];
		const [start, ...moves] = path;
		target.dispatchEvent(new TouchEvent('touchstart', { touches: at(start), bubbles: true }));
		for (const clientY of moves) target.dispatchEvent(new TouchEvent('touchmove', { touches: at(clientY), bubbles: true }));
	}, clientYs);
}

test.describe('swiping the conversation on a phone', () => {
	test('a swipe to the right from the screen edge opens the channel list', async ({ page }) => {
		await openConversation(page, 390);
		await swipeSideways(page.getByText(conversationMessage, { exact: true }), 2, 220);
		await expect(page.locator('[data-messenger-channel-list]')).toBeVisible();
		await expect(page.getByText(conversationMessage, { exact: true })).toBeHidden();
	});

	test('a swipe to the left leaves the channel list closed', async ({ page }) => {
		await openConversation(page, 390);
		await swipeSideways(page.getByText(conversationMessage, { exact: true }), 300, 140);
		await page.waitForTimeout(300);
		await expect(page.locator('[data-messenger-channel-list]')).toBeHidden();
	});

	test('a short swipe to the right leaves the channel list closed', async ({ page }) => {
		await openConversation(page, 390);
		await swipeSideways(page.getByText(conversationMessage, { exact: true }), 100, 130);
		await page.waitForTimeout(300);
		await expect(page.locator('[data-messenger-channel-list]')).toBeHidden();
	});
});

test.describe('the phone composer on Android', () => {
	test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });

	test('is 48px tall, the Material minimum touch target', async ({ page }) => {
		await openConversation(page, 412);
		const pill = await shownComposer(page).locator('.composer-input').evaluate((element) => ({ radius: parseFloat(getComputedStyle(element).borderRadius), height: element.getBoundingClientRect().height }));
		expect(pill.height).toBe(48);
		expect(pill.radius).toBeGreaterThanOrEqual(pill.height / 2);
	});
});
