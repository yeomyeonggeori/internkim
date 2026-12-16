import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { waitForHydration } from '../support/hydration';
import { notice, project, readerExternalID, signInToTheCompanyApp, type MessagesAnswer } from './company-app-fixture';

const channelRow = (page: Page, name: string) => page.locator('[data-sidebar="menu-item"]').filter({ hasText: name });

function tellEveryoneTheChannelChanged(sockets: WebSocketRoute[], conversationID: string): void {
	for (const socket of sockets) {
		socket.send(JSON.stringify({ kind: 'deliver', event: { kind: 'channel.changed', conversationID } }));
	}
}

test('a channel someone else archives leaves a member\'s sidebar without a reload, and comes back when it is restored', async ({ page }) => {
	const conversations = [notice, project];
	const sockets: WebSocketRoute[] = [];
	await signInToTheCompanyApp(page, { conversations, sockets });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-project');
	await waitForHydration(page);
	await expect(channelRow(page, '프로젝트')).toBeVisible();
	await expect(page).toHaveURL(/channel=channel-project/);

	conversations.splice(conversations.indexOf(project), 1);
	tellEveryoneTheChannelChanged(sockets, project.id);

	await expect(channelRow(page, '프로젝트')).toHaveCount(0);
	await expect(page).toHaveURL(/channel=channel-notice/);

	conversations.push(project);
	tellEveryoneTheChannelChanged(sockets, project.id);

	await expect(channelRow(page, '프로젝트')).toBeVisible();
});

test('a channel change asks the company computer again for that channel alone', async ({ page }) => {
	const conversations = [notice, project];
	const sockets: WebSocketRoute[] = [];
	const listsAsked: unknown[] = [];
	await signInToTheCompanyApp(page, { conversations, sockets, listsAsked });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await waitForHydration(page);
	await expect(channelRow(page, '프로젝트')).toBeVisible();

	conversations.splice(conversations.indexOf(project), 1, { ...project, name: '새 프로젝트' });
	tellEveryoneTheChannelChanged(sockets, project.id);

	await expect(channelRow(page, '새 프로젝트')).toBeVisible();
	expect(listsAsked.at(-1)).toEqual({ conversationIDs: [project.id] });
	const wholeLists = listsAsked.filter((body) => typeof body !== 'object' || body === null || !('conversationIDs' in body));
	expect(wholeLists).toHaveLength(1);
});

test('a reaction someone adds is read as a change since the conversation was read, not as the whole page again', async ({ page }) => {
	const sockets: WebSocketRoute[] = [];
	const messagesAsked: Record<string, unknown>[] = [];
	const greeting = { id: 'message-1', conversationID: notice.id, authorExternalID: readerExternalID, body: '안녕하세요', postedAt: '2026-10-06T02:00:00.000Z', reactions: [] as object[], attachments: [] };
	const answerMessages: MessagesAnswer = (body) => {
		messagesAsked.push(body);
		if (!body.since) return { messages: [greeting], hasMoreBefore: false, readAt: '2026-10-06T02:01:00.000Z' };
		return { messages: [{ ...greeting, reactions: [{ emoji: 'thumbsup', byExternalIDs: ['c'.repeat(64)] }] }], withdrawnIDs: [], hasMoreSince: false, readAt: '2026-10-06T02:02:00.000Z' };
	};
	await signInToTheCompanyApp(page, { conversations: [notice], sockets, answerMessages });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await waitForHydration(page);
	await expect(page.getByText('안녕하세요')).toBeVisible();
	const pagesRead = messagesAsked.length;

	for (const socket of sockets) socket.send(JSON.stringify({ kind: 'deliver', event: { kind: 'message.changed', conversationID: notice.id } }));

	await expect.poll(() => messagesAsked.slice(pagesRead)).toEqual([{ conversationID: notice.id, since: '2026-10-06T02:01:00.000Z' }]);
	await expect(page.getByRole('button', { name: /👍/ })).toBeVisible();
});

test('a conversation reopened from this device shows the agent at work once, though the agent is also typing', async ({ page }) => {
	const sockets: WebSocketRoute[] = [];
	const messagesAsked: Record<string, unknown>[] = [];
	const agentExternalID = 'b'.repeat(64);
	const greeting = { id: 'message-1', conversationID: notice.id, authorExternalID: agentExternalID, body: '무엇을 도와드릴까요?', postedAt: '2026-10-06T02:00:00.000Z', reactions: [], attachments: [] };
	const answerMessages: MessagesAnswer = (body) => {
		messagesAsked.push(body);
		if (!body.since) return { messages: [greeting], hasMoreBefore: false, readAt: '2026-10-06T02:01:00.000Z' };
		return { messages: [], withdrawnIDs: [], hasMoreSince: false, readAt: '2026-10-06T02:02:00.000Z' };
	};
	await signInToTheCompanyApp(page, { conversations: [notice], sockets, answerMessages, agentExternalID: () => agentExternalID });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await expect(page.getByText('무엇을 도와드릴까요?')).toBeVisible();
	await expect.poll(() => messagesAsked.length).toBeGreaterThan(0);

	messagesAsked.length = 0;
	sockets.length = 0;
	await page.reload();
	await waitForHydration(page);
	await expect.poll(() => messagesAsked).toEqual([{ conversationID: notice.id, since: '2026-10-06T02:01:00.000Z' }]);
	const tellEveryone = (event: object) => {
		for (const socket of sockets) socket.send(JSON.stringify({ kind: 'deliver', event: { conversationID: notice.id, ...event } }));
	};
	tellEveryone({ kind: 'typing.started', authorExternalID: agentExternalID });
	tellEveryone({ kind: 'agent.working', work: { threadID: 'message-2', deliveryID: 'turn-1', steps: [{ title: 'web_search', status: 'in_progress' }] } });

	await expect(page.getByText('web_search')).toBeVisible();
	await expect(page.locator(`[data-live-bubble="${agentExternalID}"]`).filter({ hasText: 'web_search' })).toBeVisible();
	await expect(page.getByRole('status', { name: /김인턴/ })).toHaveCount(1);
});
