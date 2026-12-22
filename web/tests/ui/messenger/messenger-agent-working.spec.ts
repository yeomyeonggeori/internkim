import { expect, test, type Page } from '@playwright/test';
import { mockDeviceMessenger } from './messenger-device-mock';

const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const agent = { id: 'person-agent', name: '김인턴', email: 'agent@example.com' };
const agentReplyTimeoutMs = 120_000;
const workingLabel = '김인턴이 작업 중이에요';

async function openAgentConversation(page: Page, messages: object[]) {
	await mockDeviceMessenger(
		page,
		reader,
		[{ id: 'channel-agent', name: '김인턴', kind: 'group', isWithTheAgent: true }],
		messages
	);
	await page.route('**/agent/api/dm**', async (route) => {
		if (route.request().method() === 'POST') {
			const { message } = route.request().postDataJSON() as { message: string };
			messages.push({ id: `message-${messages.length}`, sender: reader, text: message, sentAt: new Date().toISOString() });
		}
		await route.fulfill({
			json: {
				conversationID: 'channel-agent',
				currentUserId: reader.id,
				messages,
				hasMoreBefore: false,
				historyCursor: ''
			}
		});
	});
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-agent');
}

async function send(page: Page, text: string) {
	await page.getByRole('combobox', { name: '메시지 보내기' }).fill(text);
	await page.getByRole('button', { name: '보내기' }).click();
}

test('the agent working bubble shows as soon as a message is sent and gives up when no reply comes', async ({ page }) => {
	await page.clock.install();
	const messages: object[] = [{ id: 'message-earlier', sender: agent, text: '무엇을 도와드릴까요?', sentAt: '2026-09-28T01:00:00Z' }];
	await openAgentConversation(page, messages);

	await send(page, '다음 주 일정 정리해줘');

	const bubble = page.getByRole('status', { name: workingLabel });
	const line = page.getByRole('status').filter({ hasText: workingLabel });
	await expect(bubble).toBeVisible();
	await expect(line).toBeHidden();
	const sentMessage = page.getByText('다음 주 일정 정리해줘');
	await expect(sentMessage).toBeVisible();

	await page.clock.fastForward(agentReplyTimeoutMs);
	await expect(bubble).toBeHidden();

	messages.push({ id: 'message-late', sender: agent, text: '늦은 답장이에요', sentAt: new Date(Date.now() + agentReplyTimeoutMs).toISOString() });
	await page.clock.fastForward(30_000);
	await expect(page.locator('[data-message-id="message-late"]')).toBeVisible();
});

test('the working line above the composer shows only while the bubble is scrolled out of view', async ({ page }) => {
	const messages: object[] = Array.from({ length: 40 }, (_, index) => ({
		id: `message-earlier-${index}`,
		sender: index % 2 === 0 ? agent : reader,
		text: `이전 대화 ${index}`,
		sentAt: `2026-09-28T00:${String(index).padStart(2, '0')}:00Z`
	}));
	await openAgentConversation(page, messages);

	await send(page, '회의록 정리해줘');

	const line = page.getByRole('status').filter({ hasText: workingLabel });
	await expect(page.getByRole('status', { name: workingLabel })).toBeVisible();
	await expect(line).toBeHidden();

	await page.getByText('이전 대화 38').hover();
	await page.mouse.wheel(0, -3000);
	await expect(line).toBeVisible();

	await page.mouse.wheel(0, 3000);
	await expect(line).toBeHidden();
});

test('in a group conversation the working bubble carries the agent\'s name, as its messages do', async ({ page }) => {
	const messages: object[] = [{ id: 'message-earlier', sender: agent, text: '무엇을 도와드릴까요?', sentAt: '2026-09-28T01:00:00Z' }];
	await openAgentConversation(page, messages);

	await send(page, '다음 주 일정 정리해줘');

	const row = page.locator('[data-slot="message"]').filter({ has: page.getByRole('status', { name: workingLabel }) });
	await expect(row.locator('[data-slot="message-header"]')).toHaveText(agent.name);
});
