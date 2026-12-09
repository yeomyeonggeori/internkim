import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockDeviceMessenger, type MockConversation } from './messenger-device-mock';

const reader = { id: 'person-reader', email: 'reader@example.com' };
const firstConversation: MockConversation = { id: 'channel-draft-first', name: '초안 첫 채널', kind: 'group', myRole: 'member' };
const secondConversation: MockConversation = { id: 'channel-draft-second', name: '초안 둘째 채널', kind: 'group', myRole: 'member' };

function composerOf(page: Page): Locator {
	return page.getByRole('combobox', { name: '메시지를 입력하세요' });
}

async function openConversation(page: Page, conversation: MockConversation): Promise<void> {
	await page.locator('[data-sidebar="menu-button"]').filter({ hasText: conversation.name }).click();
	await expect(page).toHaveURL(new RegExp(`channel=${conversation.id}`));
}

test.describe('messenger composer drafts', () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await mockDeviceMessenger(page, reader, [firstConversation, secondConversation], []);
		await page.goto(`/messenger?channel=${firstConversation.id}`);
	});

	test('text typed and not sent waits in its own conversation', async ({ page }) => {
		await composerOf(page).fill('아직 보내지 않은 글');

		await openConversation(page, secondConversation);
		await expect(composerOf(page)).toHaveText('');

		await openConversation(page, firstConversation);
		await expect(composerOf(page)).toHaveText('아직 보내지 않은 글');
	});

	test('text typed and not sent is still there after a reload', async ({ page }) => {
		await composerOf(page).fill('새로 고쳐도 남는 글');

		await page.reload();
		await expect(composerOf(page)).toHaveText('새로 고쳐도 남는 글');
	});

	test('a sent message leaves no draft behind', async ({ page }) => {
		await composerOf(page).fill('보낸 글');
		await page.getByRole('button', { name: '보내기' }).click();
		await expect(composerOf(page)).toHaveText('');

		await openConversation(page, secondConversation);
		await openConversation(page, firstConversation);
		await expect(composerOf(page)).toHaveText('');
	});
});
