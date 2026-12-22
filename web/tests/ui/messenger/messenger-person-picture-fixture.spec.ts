import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { waitForHydration } from '../support/hydration';
import {
	colleagueExternalID,
	colleaguePicture,
	notice,
	readerExternalID,
	readerPicture,
	signInToTheCompanyApp,
	type MessagesAnswer
} from './company-app-fixture';

const agentExternalID = 'b'.repeat(64);
const message = (id: string, authorExternalID: string, body: string, minute: string, parentID?: string) => ({
	id,
	conversationID: notice.id,
	authorExternalID,
	body,
	parentID,
	postedAt: `2026-10-06T02:${minute}:00.000Z`,
	reactions: [],
	attachments: []
});
const answerMessages: MessagesAnswer = (body) => {
	const readAt = '2026-10-06T03:00:00.000Z';
	if (body.since) return { messages: [], withdrawnIDs: [], hasMoreSince: false, readAt };
	return {
		messages: [
			message('root', colleagueExternalID, '확인 부탁드려요.', '00'),
			message('reply', readerExternalID, '확인했습니다.', '01', 'root'),
			message('own-root', colleagueExternalID, '제가 정리하겠습니다.', '02'),
			message('own-reply', colleagueExternalID, '정리했습니다.', '03', 'own-root'),
			message('answer', agentExternalID, '무엇을 도와드릴까요?', '04')
		],
		hasMoreBefore: false,
		readAt
	};
};
const replyChipOf = (page: Page, messageID: string) => page.locator(`[data-message-id="${messageID}"]`).getByRole('button', { name: /1개 답글/ });
const senderPictureOf = (page: Page, messageID: string) => page.locator(`[data-message-id="${messageID}"] [data-slot="sender-avatar"] img`);

test('everyone is drawn from one read of the company record, and the company computer is asked for no picture', async ({ page }) => {
	const sockets: WebSocketRoute[] = [];
	const callsHeard: string[] = [];
	const picturesSigned: string[][] = [];
	await signInToTheCompanyApp(page, { conversations: [notice], sockets, answerMessages, agentExternalID: () => agentExternalID, callsHeard, picturesSigned });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await waitForHydration(page);

	await expect(senderPictureOf(page, 'root')).toHaveAttribute('src', /^blob:/);
	await expect(senderPictureOf(page, 'answer')).toHaveAttribute('src', '/agent-avatar.webp');
	await expect(replyChipOf(page, 'root').locator('img')).toHaveAttribute('alt', '이샘플');
	await expect(replyChipOf(page, 'own-root').locator('img')).toHaveAttribute('alt', '박예시');

	const ownPicture = page.locator('[data-app-rail]').getByRole('button', { name: '이샘플' }).locator('[data-slot="avatar"]');
	await expect(ownPicture.locator('img')).toBeVisible();
	const radii = await ownPicture.evaluate((root) => [root, ...root.querySelectorAll('img')].map((element) => getComputedStyle(element).borderRadius));
	expect(radii[1]).toBe(radii[0]);
	expect(['9999px', '50%']).not.toContain(radii[1]);

	expect(picturesSigned).toEqual([[readerPicture, colleaguePicture]]);
	expect(callsHeard).not.toContain('person.picture');
});

test('the agent at work has its picture before the company computer has said who the agent is', async ({ page }) => {
	const sockets: WebSocketRoute[] = [];
	let isAgentNamed = true;
	await signInToTheCompanyApp(page, { conversations: [notice], sockets, answerMessages, agentExternalID: () => (isAgentNamed ? agentExternalID : undefined) });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-notice');
	await expect(page.getByText('무엇을 도와드릴까요?')).toBeVisible();

	isAgentNamed = false;
	sockets.length = 0;
	await page.reload();
	await waitForHydration(page);
	await expect(page.getByText('무엇을 도와드릴까요?')).toBeVisible();
	await expect.poll(() => sockets.length).toBeGreaterThan(0);
	const work = { threadID: 'message-9', deliveryID: 'turn-1', steps: [{ title: 'web_search', status: 'in_progress' }] };
	for (const socket of sockets) socket.send(JSON.stringify({ kind: 'deliver', event: { kind: 'agent.working', conversationID: notice.id, work } }));

	const workRow = page.locator('[data-slot="message"]').filter({ hasText: 'web_search' });
	await expect(workRow.locator('img')).toHaveAttribute('src', '/agent-avatar.webp');
	await expect(workRow.locator('[data-slot="message-header"]')).toHaveText('김인턴');
});
