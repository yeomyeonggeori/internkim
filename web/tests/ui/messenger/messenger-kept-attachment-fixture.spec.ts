import { expect, test } from '@playwright/test';
import { notice, readerExternalID, signInToTheCompanyApp } from './company-app-fixture';

const readAt = '2026-10-06T02:00:00.000Z';
const filed = {
	id: 'message-with-a-file',
	conversationID: notice.id,
	authorExternalID: readerExternalID,
	body: '사업자등록증입니다',
	postedAt: readAt,
	reactions: [],
	attachments: [{ id: 'https://messenger.example.com/media/registration.pdf', filename: '사업자등록증.pdf', contentType: 'application/pdf', sizeBytes: 2048 }]
};

test('a file in a message kept on the device is opened again when its conversation is shown', async ({ page }) => {
	const callsHeard: string[] = [];
	const openingsHeard = () => callsHeard.filter((capability) => capability === 'person.media.prepare').length;
	await signInToTheCompanyApp(page, {
		conversations: [notice],
		sockets: [],
		callsHeard,
		answerMessages: (body) =>
			body.since ? { messages: [], hasMoreSince: false, withdrawnIDs: [], readAt } : { messages: [filed], hasMoreBefore: false, readAt }
	});

	await page.goto(`/messenger?channel=${notice.id}`);
	await expect(page.getByText('사업자등록증입니다')).toBeVisible();
	await expect.poll(openingsHeard).toBeGreaterThan(0);

	callsHeard.length = 0;
	await page.reload();
	await expect(page.getByText('사업자등록증입니다')).toBeVisible();
	await expect.poll(() => callsHeard.includes('person.messages.list')).toBe(true);
	await expect.poll(openingsHeard).toBeGreaterThan(0);
});
