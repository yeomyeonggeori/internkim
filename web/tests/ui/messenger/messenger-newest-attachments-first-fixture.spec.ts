import { expect, test } from '@playwright/test';
import { notice, readerExternalID, signInToTheCompanyApp } from './company-app-fixture';

const readAt = '2026-10-06T09:00:00.000Z';
const hours = [1, 2, 3, 4, 5, 6];
const fileOf = (hour: number) => `https://messenger.example.com/media/report-${hour}.pdf`;
const messages = hours.map((hour) => ({
	id: `message-${hour}`,
	conversationID: notice.id,
	authorExternalID: readerExternalID,
	body: `보고서 ${hour}`,
	postedAt: `2026-10-06T0${hour}:00:00.000Z`,
	reactions: [],
	attachments: [{ id: fileOf(hour), filename: `보고서 ${hour}.pdf`, contentType: 'application/pdf', sizeBytes: 2048 }]
}));

test('the files of the newest messages are opened first', async ({ page }) => {
	const filesAsked: string[] = [];
	await signInToTheCompanyApp(page, {
		conversations: [notice],
		sockets: [],
		filesAsked,
		answerMessages: () => ({ messages, hasMoreBefore: false, readAt })
	});

	await page.goto(`/messenger?channel=${notice.id}`);
	await expect(page.getByText('보고서 6', { exact: true })).toBeVisible();
	await expect.poll(() => filesAsked.length).toBeGreaterThanOrEqual(hours.length);
	expect(filesAsked.slice(0, hours.length)).toEqual(hours.toReversed().map(fileOf));
});
