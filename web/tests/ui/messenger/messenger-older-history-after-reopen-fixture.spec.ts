import { expect, test, type Page } from '@playwright/test';
import { notice, readerExternalID, signInToTheCompanyApp } from './company-app-fixture';

const readAt = '2026-10-06T09:00:00.000Z';
const messageOf = (id: string, body: string, postedAt: string) => ({
	id,
	conversationID: notice.id,
	authorExternalID: readerExternalID,
	body,
	postedAt,
	reactions: [],
	attachments: []
});
const oldMessage = messageOf('message-old', '지난달 워크숍 장소', '2026-09-01T01:00:00.000Z');
const recentMessages = Array.from({ length: 50 }, (_, index) =>
	messageOf(`message-${index}`, `최근 소식 ${index}`, `2026-10-06T01:${String(index).padStart(2, '0')}:00.000Z`)
);

async function reopenTheConversation(page: Page): Promise<void> {
	const changesAskedSince: unknown[] = [];
	await signInToTheCompanyApp(page, {
		conversations: [notice],
		sockets: [],
		searchMatches: [oldMessage],
		answerMessages: ({ before, since }) => {
			if (since) {
				changesAskedSince.push(since);
				return { messages: [], withdrawnIDs: [], hasMoreSince: false, readAt };
			}
			if (before) return { messages: before === recentMessages[0].id ? [oldMessage] : [], hasMoreBefore: false, readAt };
			return { messages: recentMessages, hasMoreBefore: true, readAt };
		}
	});
	await page.goto(`/messenger?channel=${notice.id}`);
	await expect(page.getByText('최근 소식 49', { exact: true })).toBeVisible();

	await page.reload();
	await expect(page.getByText('최근 소식 49', { exact: true })).toBeVisible();
	await expect.poll(() => changesAskedSince.length).toBeGreaterThan(0);
}

test('kept messages the reader wrote come back on their side before the company answers', async ({ page }) => {
	await reopenTheConversation(page);
	await page.routeWebSocket('**/company/*/client', () => {});
	await page.reload();
	const own = page.locator('[data-slot="message"]').filter({ hasText: '최근 소식 49' });
	await expect(own).toBeVisible();
	await expect(own).toHaveAttribute('data-align', 'end');
});

test('scrolling up after the conversation is reopened loads the older messages', async ({ page }) => {
	await reopenTheConversation(page);
	await page.getByText('최근 소식 49', { exact: true }).hover();
	await page.mouse.wheel(0, -20000);
	await expect(page.getByText(oldMessage.body, { exact: true })).toBeAttached();
});

test('a search result older than the kept messages is reached after the conversation is reopened', async ({ page }) => {
	await reopenTheConversation(page);
	await page.getByRole('button', { name: '대화 검색', exact: true }).click();
	const search = page.locator('[data-slot="conversation-search"]');
	await search.getByRole('textbox').fill('워크숍');
	await search.getByRole('button', { name: oldMessage.body }).click();

	await expect(page.locator(`[data-message-id="${oldMessage.id}"]`)).toBeInViewport();
	await expect(page.getByText('이 메시지가 있는 위치로 이동하지 못했습니다.')).toHaveCount(0);
});
