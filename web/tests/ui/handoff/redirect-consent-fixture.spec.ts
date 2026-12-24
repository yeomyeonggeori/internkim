import { expect, test } from '@playwright/test';
import { answerTheCompanyComputer, signIn, type Call } from './company-computer-fixture';

const handoffID = 'handoff-connect-1';
const redirect = {
	plugin: 'sample-calendar',
	server: 'calendar',
	host: 'accounts.example.com',
	scopes: ['https://www.example.com/auth/calendar.events'],
	authorizationURL: 'https://accounts.example.com/authorize?client_id=sample&state=handoff-connect-1'
};

const conversation = { conversationID: 'conversation-1', threadID: 'buzz:conversation-1:message-1', isDirect: true };

test('a connection page names the server, the host and what is granted, and sends the person to consent there', async ({ page }, testInfo) => {
	const calls: Call[] = [];
	await signIn(page);
	await answerTheCompanyComputer(page, calls, (call) => {
		if (call.capability === 'person.browser.handoff.watch') {
			const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
			return { status: 200, body: { handoffID, place: 'redirect', step: 'connect calendar', app: '', signInOrigin: '', expiresAt, redirect, conversation } };
		}
		return { status: 200, body: { status: call.body.outcome } };
	});
	await page.goto(`/example-co/handoff/${handoffID}`);

	await expect(page.getByRole('heading', { name: 'calendar 계정 연결' })).toBeVisible();
	await expect(page.getByText('https://www.example.com/auth/calendar.events')).toBeVisible();
	await expect(page.getByRole('link', { name: 'accounts.example.com로 이동' })).toHaveAttribute('href', redirect.authorizationURL);
	await page.screenshot({ path: testInfo.outputPath('redirect-consent.png') });

	await page.getByRole('button', { name: '그만두기' }).click();

	await expect(page.getByText('넘겨받기를 그만뒀어요')).toBeVisible();
	await expect(page.getByRole('link', { name: '대화로 돌아가기' })).toHaveAttribute('href', '/example-co/assistant?session=message-1');
	expect(calls.find((call) => call.capability === 'person.browser.handoff.finish')?.body).toEqual({ handoffID, outcome: 'abandoned' });
});
