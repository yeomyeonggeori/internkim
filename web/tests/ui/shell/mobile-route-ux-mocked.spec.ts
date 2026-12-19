import { expect, test, type Locator, type Page } from '@playwright/test';
import { waitForHydration } from '../support/hydration';
import { expectTouchTarget } from '../support/touch-target';
import { mockBuzzDisabled } from '../messenger/buzz-test-routes';
import { routeCalendarShellAPI } from '../calendar/calendar-route-shell-test-utils';
import { everyLayoutBand, everyPhoneScreen, mediumBreakpointWidth, smallBreakpointWidth } from '../support/screen-widths';

async function screenshot(page: Page, name: string) {
	const output = process.env.MOBILE_UX_SCREENSHOTS;
	if (output) await page.screenshot({ path: `${output}/${name}.png` });
}

async function boxesAtOnce(page: Page, locators: Locator[]) {
	const elements = await Promise.all(locators.map((locator) => locator.elementHandle()));
	return page.evaluate(
		(nodes) =>
			nodes.map((node) => {
				const { x, y, width, height } = node.getBoundingClientRect();
				return { x, y, width, height };
			}),
		elements
	);
}

async function fits(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test.beforeEach(async ({ page }) => {
	await mockBuzzDisabled(page);
	await page.route('**/admin/api/locale', route => route.fulfill({ json: { locale: 'ko' } }));
	await page.route('**/persona/api/user', route => route.fulfill({ json: { schemaVersion: 1, callMe: '이샘플', morningBriefing: { enabled: true, time: '09:00' } } }));
});

for (const width of everyLayoutBand) {
	test(`calendar toolbar keeps its controls on one compact mobile row at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await routeCalendarShellAPI(page);
		await page.route('**/api/v1/tools/event_list/invoke', route => route.fulfill({ json: { result: { events: [] } } }));
		await page.route('**/api/v1/tools/company_settings_get/invoke', route => route.fulfill({ json: { result: { timeZone: 'Asia/Seoul' } } }));
		await page.goto('/calendar/');
		await expect(page.locator('.calendar-stage')).toBeVisible();
		const toolbar = page.locator('.calendar-toolbar');
		await fits(page);
		if (width < smallBreakpointWidth) {
			const titleLabel = toolbar.locator('.calendar-toolbar-title');
			const more = toolbar.getByRole('button', { name: '월 일정 도구', exact: true });
			const todayButton = toolbar.getByRole('button', { name: '오늘', exact: true });
			for (const control of [titleLabel, more, todayButton]) await expect(control).toBeVisible();
			const [title, moreBox, today] = await boxesAtOnce(page, [titleLabel, more, todayButton]);
			expect(Math.abs(title.y + title.height / 2 - (moreBox.y + moreBox.height / 2))).toBeLessThan(1);
			expect(Math.abs(today.y - moreBox.y)).toBeLessThan(1);
			expect(moreBox.height).toBe(36);
			expect(today.height).toBe(36);
			await expectTouchTarget(more);
			await expectTouchTarget(toolbar.getByRole('button', { name: '오늘', exact: true }));
			await expect(toolbar.getByRole('tablist')).toBeHidden();
			await expect(toolbar.getByRole('combobox', { name: '참여자 선택', exact: true })).toBeHidden();
			await screenshot(page, `calendar-compact-${width}`);
			await more.click();
			await expect(page.getByRole('tab', { name: '주', exact: true })).toBeVisible();
			const participant = page.getByRole('combobox', { name: '참여자 선택', exact: true });
			await expect(participant).toBeVisible();
			await screenshot(page, `calendar-tools-${width}`);
			await participant.click();
			await expect(page.getByRole('combobox').last()).toBeVisible();
			await page.keyboard.press('Escape');
			await page.getByRole('button', { name: '설정', exact: true }).click();
			await expect(page.getByRole('dialog')).toBeVisible();
			await fits(page);
		} else {
			await expect(toolbar.getByRole('button', { name: '월 일정 도구', exact: true })).toBeHidden();
			await expect(toolbar.getByRole('combobox', { name: '참여자 선택', exact: true })).toBeVisible();
			await screenshot(page, `calendar-compact-${width}`);
		}
	});
}

for (const width of everyPhoneScreen) {
	test(`files open a preview from the person's workspace at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await page.goto('/files/');
		const item = page.getByRole('button', { name: /주간-회고.md/ });
		await expect(item).toBeVisible();
		await expectTouchTarget(item);
		await item.click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await fits(page);
	});
}

test('a menu opened from the keyboard focuses its first item and keeps its button tooltip closed', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.clock.install();
	await page.goto('/mail/');
	await page.getByText('메일 캐시 동작 확인', { exact: true }).first().click();
	await expect(page.getByRole('heading', { name: '메일 캐시 동작 확인', level: 2 })).toBeVisible();
	await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
	await page.getByRole('button', { name: '더 보기', exact: true }).focus();
	await page.keyboard.press('ArrowDown');
	await page.clock.runFor(1000);
	await expect(page.getByRole('menuitem', { name: '읽지 않음으로 표시', exact: true })).toBeFocused();
	await expect(page.getByRole('tooltip')).toHaveCount(0);
});

for (const viewport of [{ width: 320, height: 760 }, { width: 360, height: 760 }, { width: 390, height: 844 }, { width: 568, height: 320 }, { width: 1280, height: 800 }]) {
	test(`workspace surfaces preserve mobile controls at ${viewport.width}px`, async ({ page }) => {
		test.setTimeout(150_000);
		await page.setViewportSize(viewport);
		const mobile = viewport.width < smallBreakpointWidth;
		await page.goto('/files/');
		await expect(page.getByRole('button', { name: /주간-회고.md/ })).toBeVisible();
		await fits(page);
		await screenshot(page, `files-${viewport.width}`);
		await page.goto('/mail/');
		await expect(page.getByText('메일 캐시 동작 확인', { exact: true }).first()).toBeVisible();
		await fits(page);
		await page.getByText('메일 캐시 동작 확인', { exact: true }).first().click();
		await expect(page.getByRole('heading', { name: '메일 캐시 동작 확인', level: 2 })).toBeVisible();
		await fits(page);
		await screenshot(page, `mail-${viewport.width}`);
		if (mobile) {
			await page.getByRole('button', { name: '더 보기', exact: true }).click();
			await expect(page.getByRole('menuitem', { name: '답장', exact: true })).toBeVisible();
			await expect(page.getByRole('menuitem', { name: '전달', exact: true })).toBeVisible();
			await page.keyboard.press('Escape');
		} else {
			await expect(page.getByRole('button', { name: '답장', exact: true })).toBeVisible();
			await page.getByRole('button', { name: '더 보기', exact: true }).focus();
			await page.keyboard.press('ArrowDown');
			await expect(page.getByRole('menuitem', { name: '읽지 않음으로 표시', exact: true })).toBeFocused();
			await page.keyboard.press('Escape');
		}
		if (mobile) {
			await page.goto('/crm/');
			await expect(page.locator('[data-crm-ready="true"]')).toBeVisible();
			await page.getByRole('button', { name: 'CRM 현황', exact: true }).click();
			await expect(page.locator('[data-crm-metrics]')).toContainText('열린 거래 금액');
			await page.getByRole('button', { name: 'CRM 현황', exact: true }).click();
			for (const tabName of ['연락처', '거래']) {
				await page.getByRole('tab', { name: tabName, exact: true }).click();
				const panel = page.getByRole('tabpanel', { name: tabName });
				await panel.getByRole('button', { name: '정렬', exact: true }).click();
				await expect(panel.getByRole('button', { name: /관계처/ }).first()).toBeVisible();
				await panel.getByRole('button', { name: /관계처/ }).first().click();
			}
		}
		await page.goto('/memory/schedules/');
		await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
		await expect(page.getByRole('button', { name: '수정', exact: true }).first()).toBeVisible();
		await fits(page);
		await screenshot(page, `schedules-${viewport.width}`);
		await page.getByRole('button', { name: '수정', exact: true }).first().click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await fits(page);
		await screenshot(page, `schedule-edit-${viewport.width}`);
		await page.keyboard.press('Escape');
		await page.goto('/runs/');
		await expect(page.locator(viewport.width < mediumBreakpointWidth ? '[data-task-run-mobile-list] > *' : 'tbody tr').first()).toBeVisible();
		await fits(page);
		await screenshot(page, `runs-${viewport.width}`);
		await page.goto('/runs/dev-task-run-001');
		await expect(page.locator('main')).toBeVisible();
		await fits(page);
		await screenshot(page, `run-detail-${viewport.width}`);
		await page.goto('/settings/');
		await expect(page.getByRole('link', { name: '로그인·보안', exact: true }).first()).toBeVisible();
		await fits(page);
		await screenshot(page, `settings-${viewport.width}`);
		await page.goto('/settings/setup/');
		await expect(page.locator('main')).toBeVisible();
		await fits(page);
		await screenshot(page, `setup-${viewport.width}`);
		await routeCalendarShellAPI(page);
		await page.goto('/calendar/');
		await expect(page.locator('.calendar-stage')).toBeVisible();
		await fits(page);
		await screenshot(page, `calendar-${viewport.width}`);
		await page.goto('/calendar/embed/');
		await expect(page.locator('.calendar-stage')).toBeVisible();
		await fits(page);
		await screenshot(page, `calendar-embed-${viewport.width}`);
	});
}

test('the app keeps clear of the status bar and home indicator and its tabs answer down to the screen edge', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await routeCalendarShellAPI(page);
	await page.route('**/api/v1/tools/event_list/invoke', route => route.fulfill({ json: { result: { events: [] } } }));
	await page.route('**/api/v1/tools/company_settings_get/invoke', route => route.fulfill({ json: { result: { timeZone: 'Asia/Seoul' } } }));
	const session = await page.context().newCDPSession(page);
	await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
	await page.goto('/calendar/');
	await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);
	const navigation = page.locator('.internkim-app-mobile-navigation');
	await expect(navigation).toBeVisible();
	await expect(page.locator('.internkim-app-header')).toBeHidden();
	const contentTop = await page.locator('.calendar-toolbar').evaluate(toolbar => toolbar.getBoundingClientRect().top);
	expect(contentTop).toBeGreaterThanOrEqual(47);
	const statusBarBackdrop = await page.locator('[data-app-status-bar-backdrop]').evaluate(backdrop => {
		const bounds = backdrop.getBoundingClientRect();
		const style = getComputedStyle(backdrop);
		return {
			top: bounds.top,
			height: bounds.height,
			backgroundImage: style.backgroundImage,
			zIndex: Number(style.zIndex)
		};
	});
	expect(statusBarBackdrop.top).toBe(0);
	expect(statusBarBackdrop.height).toBeGreaterThanOrEqual(47);
	expect(statusBarBackdrop.backgroundImage).toContain('linear-gradient');
	const lastLabelBottom = await navigation.locator('a, button').last().locator('span').evaluate(label => label.getBoundingClientRect().bottom);
	expect(844 - lastLabelBottom).toBeGreaterThanOrEqual(34);
	const tabsUnderTheScreenEdge = await navigation.locator('a, button').evaluateAll(items =>
		items.map(item => {
			const bounds = item.getBoundingClientRect();
			return document.elementFromPoint(bounds.left + bounds.width / 2, 843)?.closest('a, button') === item;
		})
	);
	expect(tabsUnderTheScreenEdge).toEqual([true, true, true, true, true]);

	await waitForHydration(page);
	await navigation.locator('button').last().click();
	const sheetContent = page.locator('[data-slot="sheet-content"]');
	const sheetOverlay = page.locator('[data-slot="sheet-overlay"]');
	await expect(sheetContent).toBeVisible();
	await expect(sheetOverlay).toBeVisible();
	const sidebarLayering = await page.evaluate(() => {
		const overlay = document.querySelector('[data-slot="sheet-overlay"]');
		const content = document.querySelector('[data-slot="sheet-content"]');
		const firstItem = content?.querySelector('button, a');
		if (!overlay || !content || !firstItem) return null;
		const overlayBounds = overlay.getBoundingClientRect();
		const contentBounds = content.getBoundingClientRect();
		const firstItemBounds = firstItem.getBoundingClientRect();
		return {
			overlayTop: overlayBounds.top,
			overlayZIndex: Number(getComputedStyle(overlay).zIndex),
			contentTop: contentBounds.top,
			contentZIndex: Number(getComputedStyle(content).zIndex),
			firstItemTop: firstItemBounds.top,
			topLeftHitSlot: document.elementFromPoint(16, 20)?.getAttribute('data-slot'),
			topRightHitSlot: document.elementFromPoint(374, 20)?.closest('[data-slot="sheet-content"]')?.getAttribute('data-slot')
		};
	});
	expect(sidebarLayering).not.toBeNull();
	expect(sidebarLayering?.overlayTop).toBe(0);
	expect(sidebarLayering?.contentTop).toBe(0);
	expect(sidebarLayering?.firstItemTop).toBeGreaterThanOrEqual(47);
	expect(sidebarLayering?.overlayZIndex).toBeGreaterThan(statusBarBackdrop.zIndex);
	expect(sidebarLayering?.contentZIndex).toBeGreaterThan(sidebarLayering?.overlayZIndex ?? 0);
	expect(sidebarLayering?.topLeftHitSlot).toBe('sheet-overlay');
	expect(sidebarLayering?.topRightHitSlot).toBe('sheet-content');

	const sheetUnderTheStatusBar = await sheetContent.evaluate((sheet) => {
		const fade = sheet.querySelector('[data-sheet-status-bar-fade]');
		const scroller = fade?.nextElementSibling;
		if (!fade || !scroller) return null;
		return {
			fadeBackground: getComputedStyle(fade).backgroundImage,
			fadeHeight: fade.getBoundingClientRect().height,
			scrollerTop: scroller.getBoundingClientRect().top
		};
	});
	expect(sheetUnderTheStatusBar?.fadeBackground).toContain('linear-gradient');
	expect(sheetUnderTheStatusBar?.fadeHeight).toBe(47);
	expect(sheetUnderTheStatusBar?.scrollerTop, 'the sheet scrolls under the status bar, where the fade covers it').toBe(0);
});

async function swipeAcross(page: Page, from: number, to: number, y: number) {
	await page.locator('[data-slot="sheet-content"]').evaluate(
		(sheet, { from, to, y }) => {
			const at = (type: string, x: number, pointY: number) =>
				new PointerEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: pointY, bubbles: true });
			sheet.dispatchEvent(at('pointerdown', from, y));
			for (let step = 1; step <= 6; step += 1) window.dispatchEvent(at('pointermove', from + ((to - from) * step) / 6, y));
			window.dispatchEvent(at('pointerup', to, y));
		},
		{ from, to, y }
	);
}

test('a side sheet closes when it is swiped toward its edge, and stays when the swipe is up and down', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await routeCalendarShellAPI(page);
	await page.route('**/api/v1/tools/event_list/invoke', route => route.fulfill({ json: { result: { events: [] } } }));
	await page.route('**/api/v1/tools/company_settings_get/invoke', route => route.fulfill({ json: { result: { timeZone: 'Asia/Seoul' } } }));
	await page.goto('/calendar/');
	await expect(page.locator('.calendar-toolbar')).toBeVisible();
	await waitForHydration(page);
	const navigation = page.locator('.internkim-app-mobile-navigation');
	await navigation.locator('button').last().click();
	const sheetContent = page.locator('[data-slot="sheet-content"]');
	await expect(sheetContent).toBeVisible();

	await page.locator('[data-slot="sheet-content"]').evaluate((sheet) => {
		const at = (type: string, y: number) =>
			new PointerEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: 200, clientY: y, bubbles: true });
		sheet.dispatchEvent(at('pointerdown', 300));
		for (let step = 1; step <= 6; step += 1) window.dispatchEvent(at('pointermove', 300 + step * 30));
		window.dispatchEvent(at('pointerup', 480));
	});
	await expect(sheetContent).toBeVisible();

	await swipeAcross(page, 150, 160, 400);
	await expect(sheetContent).toBeVisible();

	await swipeAcross(page, 150, 330, 400);
	await expect(sheetContent).toBeHidden();
});
