import { expect, test, type WebSocketRoute } from '@playwright/test';
import { readerExternalID, signInToTheCompanyApp, type Conversation } from './company-app-fixture';
import { storeUploads } from './messenger-video-send';
import { waitForHydration } from '../support/hydration';

const channel: Conversation = { id: 'channel-sending-attachments', name: '첨부 채널', kind: 'group', isPrivate: false, participantExternalIDs: [readerExternalID] };
const onePixelPNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

test('attachments still uploading show as attachments, never as their file names in a bubble', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	const sockets: WebSocketRoute[] = [];
	await signInToTheCompanyApp(page, { conversations: [channel], sockets });
	let releaseUpload: () => void = () => {};
	const uploadReleased = new Promise<void>((resolve) => (releaseUpload = resolve));
	await page.route(storeUploads, async (route) => {
		await uploadReleased;
		await route.fulfill({ json: { Key: 'asset/stored' } });
	});
	await page.goto(`/messenger?channel=${channel.id}`);
	await waitForHydration(page);

	await page.locator('.channel-composer input[type="file"]').first().setInputFiles([
		{ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(onePixelPNG, 'base64') },
		{ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }
	]);
	await page.getByRole('button', { name: '보내기' }).click();

	const sending = page.locator('[data-message-id^="pending-"]');
	await expect(sending.getByRole('status', { name: '올리는 중' })).toBeVisible();
	await expect(sending.getByText('notes.pdf')).toBeVisible();
	await expect(sending.getByText('올리는 중')).toBeVisible();
	await expect(sending.locator('[data-slot="bubble"]')).toHaveCount(0);
	await expect(sending.getByText('photo.png')).toHaveCount(0);

	releaseUpload();
	await expect(sending.getByRole('status', { name: '올리는 중' })).toHaveCount(0);
});
