import { expect, test } from '@playwright/test';
import { answerTheCompanyComputer, signIn, type Answer, type Call } from '../handoff/company-computer-fixture';

async function arriveFromTheProvider(page: import('@playwright/test').Page, search: string, finished: Answer = { status: 200, body: { status: 'done' } }): Promise<Call[]> {
	const calls: Call[] = [];
	await signIn(page);
	await answerTheCompanyComputer(page, calls, () => finished);
	await page.goto(`/oauth/callback?${search}`);
	return calls;
}

function finishesOf(calls: Call[]): Call[] {
	return calls.filter((call) => call.capability === 'person.browser.handoff.finish');
}

test('a person sent back after consenting finishes the connection with the code, which then leaves the address', async ({ page }, testInfo) => {
	const conversation = { conversationID: 'conversation-1', threadID: 'buzz:conversation-1:message-1', isDirect: true };
	const calls = await arriveFromTheProvider(page, 'code=code-1&state=handoff-3&scope=calendar.events', { status: 200, body: { status: 'done', conversation } });

	await expect(page.getByText('연결했어요')).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath('connected.png') });
	expect(finishesOf(calls)).toEqual([{ capability: 'person.browser.handoff.finish', body: { handoffID: 'handoff-3', outcome: 'done', code: 'code-1' } }]);
	expect(page.url()).not.toContain('code-1');

	await page.getByRole('link', { name: '대화로 돌아가기' }).click();
	await expect(page).toHaveURL(/\/example-co\/assistant\/?\?session=message-1$/);
});

test('a person who declined at the provider ends the connection abandoned', async ({ page }) => {
	const calls = await arriveFromTheProvider(page, 'error=access_denied&state=handoff-3', { status: 200, body: { status: 'abandoned' } });

	await expect(page.getByText('연결하지 않았어요')).toBeVisible();
	expect(finishesOf(calls)).toEqual([{ capability: 'person.browser.handoff.finish', body: { handoffID: 'handoff-3', outcome: 'abandoned' } }]);
});

test('a connection that already ended says so instead of claiming it connected', async ({ page }) => {
	await arriveFromTheProvider(page, 'code=code-1&state=handoff-3', { status: 404, body: { error: 'this browser hand-over is no longer open' } });

	await expect(page.getByText('이 연결 요청은 끝났어요')).toBeVisible();
	await expect(page.getByText('연결했어요')).toHaveCount(0);
});
