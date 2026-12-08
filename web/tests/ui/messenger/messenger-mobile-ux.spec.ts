import { expect, test, type Page } from '@playwright/test';
import { mockDeviceMessenger } from './messenger-device-mock';
import { swipeSideways } from './swipe-sideways';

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
	await expect(page.getByRole('combobox', { name: '메시지를 입력하세요' })).toBeVisible();
}

test('mobile More retains global actions and returns focus', async ({ page }) => {
	await openConversation(page, 390);
	const more = page.getByRole('button', { name: '더보기', exact: true });
	await more.click();
	const sheet = page.getByRole('dialog', { name: '더보기' });
	await expect(sheet.getByRole('button', { name: '새로고침' })).toBeVisible();
	await expect(sheet.getByRole('button', { name: '언어 변경' })).toBeVisible();
	await expect(sheet.getByRole('button', { name: 'Toggle theme' })).toBeVisible();
	await sheet.getByRole('button', { name: 'Toggle theme' }).click();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();
	await expect(more).toBeFocused();
});

test('a swipe to the right from the screen edge opens the channel list', async ({ page }) => {
	await openConversation(page, 390);
	await swipeSideways(page.getByText(conversationMessage, { exact: true }), 2, 160);
	await expect(page.getByRole('dialog', { name: '채널' })).toBeVisible();
});
