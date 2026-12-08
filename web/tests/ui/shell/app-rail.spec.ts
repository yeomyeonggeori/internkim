import { expect, type Locator, type Page, test } from '@playwright/test';
import { feedbackFormURL } from '../../../src/lib/components/app-rail-config';

const appRailSelector = '[data-app-rail]';

const memoryFactsFixture = { personID: 'person-1', layers: [{ scopeType: 'person', scopeID: 'person-1' }, { scopeType: 'workspace' }], index: { embeddingModel: 'google/embeddinggemma-2', current: 0, stale: 0 }, facts: [] };

type RailConversation = {
	id: string;
	name: string;
	kind: 'dm' | 'group';
	unread: { status: 'exact'; value: number };
};

test.describe('app rail', () => {
	test.beforeEach(async ({ page }) => {
		await page.route('**/admin/api/session', async (route) => {
			await route.fulfill({ json: { email: 'tester@example.com' } });
		});
		await page.route('**/admin/api/locale', async (route) => {
			await route.fulfill({ json: { locale: 'ko' } });
		});
		await page.route('**/auth/session**', async (route) => {
			await route.fulfill({ json: { authenticated: true, email: 'tester@example.com' } });
		});
		await page.route('**/memory/api/facts**', async (route) => {
			await route.fulfill({ json: memoryFactsFixture });
		});
	});

	test('marks only the current rail item as active', async ({ page }) => {
		await page.setViewportSize({ width: 930, height: 1904 });
		await page.goto('/memory/');

		const appRail = page.locator(appRailSelector);
		await expect(appRail.getByRole('link', { name: '기억' })).toHaveAttribute('data-active', 'true');
		await expect(appRail.getByRole('link', { name: '업무' })).not.toHaveAttribute('data-active');
		await expect(appRail.getByRole('link', { name: '문의하기' })).not.toHaveAttribute('data-active');
	});

	test('names a collapsed rail icon in a tooltip on hover', async ({ page }) => {
		await page.setViewportSize({ width: 930, height: 1904 });
		await page.goto('/memory/');

		await hoverUntilVisible(page.locator(appRailSelector).getByRole('link', { name: '업무' }), railTooltip(page, '업무'));
	});

	test('counts unread direct messages on the messenger rail item while another page is open', async ({ page }) => {
		await answerConversations(page, [
			{ id: 'dm-1', name: '박예시', kind: 'dm', unread: { status: 'exact', value: 2 } },
			{ id: 'dm-2', name: '최견본', kind: 'dm', unread: { status: 'exact', value: 1 } },
			{ id: 'channel-1', name: '공지', kind: 'group', unread: { status: 'exact', value: 7 } }
		]);
		await page.setViewportSize({ width: 930, height: 1904 });
		await page.goto('/memory/');

		await expect(railItem(page, '메신저').getByTestId('app-rail-nav-badge')).toHaveText(/^읽지 않은 메시지\s*3$/);
		await expect(railItem(page, '메신저').getByTestId('app-rail-nav-dot')).toHaveCount(0);
		await expect(railItem(page, '업무').getByTestId('app-rail-nav-badge')).toHaveCount(0);
	});

	test('marks the messenger rail item with a dot when only channels have new posts', async ({ page }) => {
		await answerConversations(page, [
			{ id: 'dm-1', name: '박예시', kind: 'dm', unread: { status: 'exact', value: 0 } },
			{ id: 'channel-1', name: '공지', kind: 'group', unread: { status: 'exact', value: 7 } }
		]);
		await page.setViewportSize({ width: 930, height: 1904 });
		await page.goto('/memory/');

		await expect(railItem(page, '메신저').getByTestId('app-rail-nav-dot')).toHaveText('채널에 새 글 있음');
		await expect(railItem(page, '메신저').getByTestId('app-rail-nav-badge')).toHaveCount(0);
	});

	test('reaches the messenger from the first tab of the bottom navigation', async ({ page }) => {
		await page.setViewportSize({ width: 444, height: 866 });
		await page.goto('/memory/');

		const firstTab = mobileBottomNavigation(page).getByRole('link').first();
		await expect(firstTab).toHaveAttribute('aria-label', '메신저');
		await expect(firstTab).toHaveAttribute('href', '/messenger');
	});

	test('keeps mail in the more sheet instead of the bottom navigation', async ({ page }) => {
		await page.setViewportSize({ width: 444, height: 866 });
		await page.goto('/memory/');

		const bottomNavigation = mobileBottomNavigation(page);
		await expect(bottomNavigation.getByRole('link', { name: '메일' })).toHaveCount(0);

		await openUntilVisible(
			bottomNavigation.getByRole('button', { name: '더보기', exact: true }),
			page.getByRole('dialog').getByRole('link', { name: '메일' })
		);
	});

	test('opens the channel list from the messenger header on a narrow screen', async ({ page }) => {
		await page.setViewportSize({ width: 444, height: 866 });
		await page.goto('/messenger/');

		const openChannelList = page.getByRole('button', { name: '채널 목록 열기' });
		await expect(openChannelList).toBeVisible();

		await openUntilVisible(openChannelList, page.getByRole('dialog', { name: '채널' }));
	});

	test('opens the contact form from the rail footer', async ({ page, context }) => {
		await context.route('https://forms.gle/**', async (route) => {
			await route.fulfill({ contentType: 'text/html', body: '<title>internkim feedback</title>' });
		});
		await page.setViewportSize({ width: 930, height: 1904 });
		await page.goto('/memory/');

		const contactLink = page.getByRole('link', { name: '문의하기' });
		await expect(contactLink).toHaveAttribute('href', feedbackFormURL);
		await expect(contactLink).toHaveAttribute('target', '_blank');
		await expect(contactLink).toHaveAttribute('rel', 'noopener noreferrer');

		const popupPromise = page.waitForEvent('popup');
		await contactLink.click();
		const popup = await popupPromise;

		await expect(popup).toHaveURL(feedbackFormURL);
	});
});

function railTooltip(page: Page, label: string): Locator {
	return page.locator('[data-slot="tooltip-content"]', { hasText: label });
}

async function hoverUntilVisible(trigger: Locator, revealed: Locator): Promise<void> {
	await expect(async () => {
		await trigger.page().mouse.move(600, 600);
		await trigger.hover();
		await expect(revealed).toBeVisible({ timeout: 1_000 });
	}).toPass({ timeout: 15_000 });
}

async function openUntilVisible(trigger: Locator, revealed: Locator): Promise<void> {
	await expect(async () => {
		await trigger.click();
		await expect(revealed).toBeVisible({ timeout: 1_000 });
	}).toPass({ timeout: 15_000 });
}

function mobileBottomNavigation(page: Page): ReturnType<Page['locator']> {
	return page.locator('nav[aria-label]').filter({ has: page.getByRole('button', { name: '더보기', exact: true }) });
}

function railItem(page: Page, label: string): Locator {
	return page.locator(`${appRailSelector} [data-sidebar="menu-item"]`).filter({ has: page.getByRole('link', { name: label, exact: true }) });
}

async function answerConversations(page: Page, conversations: RailConversation[]): Promise<void> {
	await page.route('**/agent/api/channels', async (route) => {
		await route.fulfill({ json: { conversations } });
	});
}
