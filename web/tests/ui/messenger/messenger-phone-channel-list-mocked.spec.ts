import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockDeviceMessenger } from './messenger-device-mock';

const screen = { width: 390, height: 844 };
const statusBarHeight = 47;
const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const channels = Array.from({ length: 30 }, (_, index) => ({
	id: `channel-${index + 1}`,
	name: `채널 ${index + 1}`,
	kind: 'group' as const,
	myRole: 'member'
}));

function channelListOf(page: Page): Locator {
	return page.locator('[data-messenger-channel-list]');
}

function askFieldOf(page: Page): Locator {
	return page.locator('.app-ask-agent-dock .composer-input');
}

async function edgesOf(locator: Locator): Promise<{ top: number; bottom: number }> {
	const box = await locator.boundingBox();
	if (box === null) throw new Error('the element has no layout box to measure');
	return { top: box.y, bottom: box.y + box.height };
}

async function capture(page: Page, name: string) {
	const output = process.env.MOBILE_UX_SCREENSHOTS;
	if (output) await page.screenshot({ path: `${output}/${name}.png` });
}

test.beforeEach(async ({ page }) => {
	await page.setViewportSize(screen);
	const session = await page.context().newCDPSession(page);
	await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: statusBarHeight, bottom: 34, left: 0, right: 0 } });
	await mockDeviceMessenger(page, reader, channels, []);
	await page.goto('/messenger');
	await expect(channelListOf(page).getByRole('button', { name: '채널 1', exact: true })).toBeVisible();
	await expect(askFieldOf(page)).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
	test.describe(`in the ${colorScheme} theme`, () => {
		test.use({ colorScheme });

		test('the channel list runs from beneath the status bar to beneath the ask field in the color of the page', async ({ page }) => {
			await capture(page, `channel-list-${colorScheme}`);
			expect(await edgesOf(channelListOf(page).locator('[data-page-scroll]'))).toEqual({ top: 0, bottom: screen.height });
			const firstRow = channelListOf(page).getByRole('button').first();
			expect((await edgesOf(firstRow)).top).toBeGreaterThanOrEqual(statusBarHeight);

			const colors = await channelListOf(page).evaluate((list) => {
				const painted = [...list.querySelectorAll('*')]
					.filter((element) => element.getBoundingClientRect().height >= list.getBoundingClientRect().height)
					.map((element) => getComputedStyle(element).backgroundColor)
					.filter((color) => color !== 'rgba(0, 0, 0, 0)');
				return { list: [...new Set(painted)], page: getComputedStyle(document.body).backgroundColor };
			});
			expect(colors.list).toEqual([colors.page]);
		});
	});
}

test('a conversation with no messages yet centers its notice in the room above the ask field', async ({ page }) => {
	await channelListOf(page).getByRole('button', { name: '채널 1', exact: true }).click();
	const notice = page.locator('[data-slot="empty"]');
	await expect(notice).toBeVisible();
	await capture(page, 'conversation-empty');

	expect((await edgesOf(notice)).bottom).toBeLessThanOrEqual((await edgesOf(askFieldOf(page))).top);
});

test('a conversation opened from the list keeps its header below the status bar and its composer above the tabs', async ({ page }) => {
	await channelListOf(page).getByRole('button', { name: '채널 1', exact: true }).click();
	const composer = page.locator('.channel-composer').filter({ visible: true });
	await expect(composer).toHaveCount(1);
	await capture(page, 'conversation');

	expect((await edgesOf(page.getByRole('button', { name: '대화 검색' }))).top).toBeGreaterThanOrEqual(statusBarHeight);
	const tabs = await edgesOf(page.locator('.internkim-app-mobile-navigation'));
	expect((await edgesOf(composer)).bottom).toBeLessThanOrEqual(tabs.top);
});
