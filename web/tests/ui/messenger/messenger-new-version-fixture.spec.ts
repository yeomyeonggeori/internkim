import { expect, test, type Page } from '@playwright/test';
import { waitForHydration } from '../support/hydration';
import { notice, readerExternalID, signInToTheCompanyApp } from './company-app-fixture';

const message = {
	id: 'message-before-the-new-version',
	conversationID: notice.id,
	authorExternalID: readerExternalID,
	body: '새 버전 전에 보낸 메시지',
	postedAt: '2026-10-06T01:00:00.000Z',
	reactions: [],
	attachments: []
};

async function deployANewVersionAfterThePageLoads(page: Page): Promise<{ replace: () => void }> {
	let isOldCodeGone = false;
	await page.route('**/_app/immutable/**/*.js', (route) => (isOldCodeGone ? route.fulfill({ status: 404, body: '' }) : route.fallback()));
	page.on('request', (request) => {
		if (request.isNavigationRequest()) isOldCodeGone = false;
	});
	return { replace: () => (isOldCodeGone = true) };
}

test.use({ serviceWorkers: 'block' });

async function openTheEmojiPicker(page: Page): Promise<void> {
	const row = page.locator(`[data-message-id="${message.id}"]`);
	await row.hover();
	await row.getByRole('button', { name: '공감 추가' }).click();
}

test('a picker whose code a new version removed brings the new version in', async ({ page }) => {
	await signInToTheCompanyApp(page, {
		conversations: [notice],
		sockets: [],
		answerMessages: () => ({ messages: [message], hasMoreBefore: false })
	});
	const deployment = await deployANewVersionAfterThePageLoads(page);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`/messenger?channel=${notice.id}`);
	await waitForHydration(page);
	await expect(page.getByText(message.body)).toBeVisible();

	deployment.replace();
	const reloaded = page.waitForEvent('load');
	await openTheEmojiPicker(page);
	await reloaded;

	await waitForHydration(page);
	await openTheEmojiPicker(page);
	await expect(page.getByPlaceholder('이모지 검색')).toBeVisible();
});
