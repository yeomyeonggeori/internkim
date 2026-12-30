import { expect, test, type Page } from '@playwright/test';
import { mockDeviceMessenger } from './messenger-device-mock';

const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const agent = { id: 'person-agent', name: '김인턴', email: 'agent@example.com' };
const workingLabel = '김인턴이 작업 중이에요';

type SentMessage = { message: string; replyToRootId?: string };

async function openConversation(page: Page, path: string, kind: 'dm' | 'group', messages: object[]) {
	await mockDeviceMessenger(page, reader, [{ id: 'channel-agent', name: '김인턴', kind, isWithTheAgent: true }], messages);
	await page.route('**/agent/api/dm**', async (route) => {
		if (route.request().method() === 'POST') {
			const { message, replyToRootId }: SentMessage = route.request().postDataJSON();
			messages.push({ id: `message-${messages.length}`, threadRootId: replyToRootId, sender: reader, text: message, sentAt: new Date().toISOString() });
		}
		await route.fulfill({
			json: { conversationID: 'channel-agent', currentUserId: reader.id, messages, hasMoreBefore: false, historyCursor: '' }
		});
	});
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(path);
}

async function send(page: Page, text: string) {
	await page.getByRole('combobox', { name: /메시지 보내기|김인턴에게 요청하기/ }).fill(text);
	await page.getByRole('button', { name: '보내기', exact: true }).click();
}

test('the agent working bubble shows as soon as a message is sent and stays until the answer, past a report made on the way', async ({ page }) => {
	await page.clock.install();
	const messages: object[] = [];
	const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
	await openConversation(page, '/assistant', 'dm', messages);

	await send(page, '다음 주 일정 정리해줘');

	const bubble = page.getByRole('status', { name: workingLabel });
	const line = page.getByRole('status').filter({ hasText: workingLabel });
	await expect(bubble).toBeVisible();
	await expect(line).toBeHidden();
	await expect(page.getByRole('paragraph').filter({ hasText: '다음 주 일정 정리해줘' })).toBeVisible();

	await page.clock.fastForward(10 * 60_000);
	await expect(bubble).toBeVisible();

	messages.push({ id: 'message-report', threadRootId: 'message-0', sender: agent, text: '일정 세 개를 찾았습니다', sentAt: minutesFromNow(10), isCheckpoint: true });
	await page.clock.fastForward(30_000);
	await expect(page.locator('[data-message-id="message-report"]')).toBeVisible();
	await expect(bubble).toBeVisible();

	messages.push({ id: 'message-answer', threadRootId: 'message-0', sender: agent, text: '정리했습니다', sentAt: minutesFromNow(11) });
	await page.clock.fastForward(30_000);
	await expect(page.locator('[data-message-id="message-answer"]')).toBeVisible();
	await expect(bubble).toBeHidden();
});

test('an answer written before my second message was read leaves that message waiting', async ({ page }) => {
	await page.clock.install();
	const messages: object[] = [];
	const answer = (id: string, text: string, answeredMessageIDs: string[]) =>
		messages.push({ id, threadRootId: 'message-0', sender: agent, text, sentAt: new Date().toISOString(), answeredMessageIDs });
	await openConversation(page, '/assistant', 'dm', messages);
	const bubble = page.getByRole('status', { name: workingLabel });

	await send(page, '표로 정리해줘');
	await expect(bubble).toBeVisible();
	await send(page, '제목도 붙여줘');
	await expect(page.getByRole('paragraph').filter({ hasText: '제목도 붙여줘' })).toBeVisible();

	answer('message-first', '표로 정리했습니다', ['message-0']);
	await page.clock.fastForward(30_000);
	await expect(page.locator('[data-message-id="message-first"]')).toBeVisible();
	await expect(bubble).toBeVisible();

	answer('message-second', '제목을 붙였습니다', ['message-1']);
	await page.clock.fastForward(30_000);
	await expect(page.locator('[data-message-id="message-second"]')).toBeVisible();
	await expect(bubble).toBeHidden();
});

test('a message in a channel the agent is in waits for no answer from it', async ({ page }) => {
	await openConversation(page, '/messenger?channel=channel-agent', 'group', [{ id: 'message-earlier', sender: agent, text: '필요하면 불러 주세요', sentAt: '2026-09-28T01:00:00Z' }]);

	await send(page, '점심 먹고 올게요');

	await expect(page.getByText('점심 먹고 올게요')).toBeVisible();
	await expect(page.getByRole('status', { name: workingLabel })).toBeHidden();
});

test('the working line above the composer shows only while the bubble is scrolled out of view', async ({ page }) => {
	const messages: object[] = Array.from({ length: 40 }, (_, index) => ({
		id: `message-earlier-${index}`,
		threadRootId: index === 0 ? undefined : 'message-earlier-0',
		sender: index % 2 === 0 ? reader : agent,
		text: `이전 대화 ${index}`,
		sentAt: `2026-09-28T00:${String(index).padStart(2, '0')}:00Z`
	}));
	await openConversation(page, '/assistant', 'dm', messages);
	await page.getByText('이전 대화 0').click();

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

test('a request from the Intern Kim tab stays in that tab after leaving an open channel', async ({ page }) => {
	const messages: object[] = [];
	await openConversation(page, '/messenger?channel=channel-agent', 'group', messages);
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByRole('combobox', { name: '메시지 보내기' })).toBeVisible();

	await page.getByRole('navigation').getByRole('link', { name: '김인턴', exact: true }).click();
	await expect(page).toHaveURL(/\/assistant/);
	await send(page, '다음 주 일정 정리해줘');

	await expect(page.getByRole('paragraph').filter({ hasText: '다음 주 일정 정리해줘' })).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
});
