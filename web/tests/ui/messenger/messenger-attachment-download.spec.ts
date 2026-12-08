import { expect, test, type Page } from '@playwright/test';
import { filesSentTo, insideTheIPhoneApp, insideTheMacApp, refuseCommand, withTheDownloadPlugins } from '../support/iphone-app';
import { mockDeviceMessenger } from './messenger-device-mock';

const channelID = 'channel-attachment-download';
const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const author = { id: 'person-author', name: '박예시', email: 'author@example.com' };
const storeOrigin = 'https://store.example.com';
const pictureName = '회의 사진.png';
const fileName = '회의록 초안.pdf';
const notesText = '회의록 초안 본문';
const onePixelPNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64'
);

const pictureMessage = {
	id: 'message-picture',
	sender: author,
	text: '',
	sentAt: '2026-10-07T01:00:00Z',
	attachments: [
		{
			kind: 'image',
			url: 'meeting-picture',
			source: `${storeOrigin}/object/sign/asset/meeting-picture.png?token=sample`,
			filename: pictureName,
			widthPixels: 120,
			heightPixels: 120
		}
	]
};

const fileMessage = {
	id: 'message-file',
	sender: author,
	text: '',
	sentAt: '2026-10-07T01:05:00Z',
	attachments: [
		{
			kind: 'file',
			url: 'meeting-notes',
			source: `${storeOrigin}/object/sign/asset/meeting-notes.pdf?token=sample`,
			filename: fileName,
			mimeType: 'application/pdf',
			sizeBytes: 2048
		}
	]
};

async function mockStore(page: Page): Promise<void> {
	await page.route(`${storeOrigin}/**`, async (route) => {
		const address = new URL(route.request().url());
		const downloadAs = address.searchParams.get('download');
		const headers: Record<string, string> = downloadAs
			? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(downloadAs)}` }
			: {};
		if (address.pathname.endsWith('.pdf')) {
			await route.fulfill({ body: notesText, contentType: 'application/pdf', headers });
			return;
		}
		await route.fulfill({ body: onePixelPNG, contentType: 'image/png', headers });
	});
}

test.describe('messenger attachment download', () => {
	test.beforeEach(async ({ page }) => {
		await mockStore(page);
		await mockDeviceMessenger(
			page,
			reader,
			[{ id: channelID, name: '첨부 채널', kind: 'group', myRole: 'member' }],
			[pictureMessage, fileMessage]
		);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
	});

	test('the viewer downloads the picture under its own name and zooms it', async ({ page }) => {
		await page.getByRole('button', { name: pictureName }).click();
		const viewer = page.getByRole('dialog');
		await expect(viewer.getByText(pictureName)).toBeVisible();

		const downloading = page.waitForEvent('download');
		await viewer.getByRole('button', { name: '다운로드' }).click();
		expect((await downloading).suggestedFilename()).toBe(pictureName);

		await expect(viewer.getByText('100%')).toBeVisible();
		await viewer.getByRole('button', { name: '확대' }).click();
		await expect(viewer.getByText('110%')).toBeVisible();
	});

	test('a file card downloads the file under its own name', async ({ page }) => {
		const downloading = page.waitForEvent('download');
		await page.getByRole('button', { name: '다운로드' }).click();
		expect((await downloading).suggestedFilename()).toBe(fileName);
	});
});

test.describe('messenger attachment download inside the iPhone app', () => {
	test.beforeEach(async ({ page }) => {
		await insideTheIPhoneApp(page);
		await withTheDownloadPlugins(page);
		await mockStore(page);
		await mockDeviceMessenger(
			page,
			reader,
			[{ id: channelID, name: '첨부 채널', kind: 'group', myRole: 'member' }],
			[pictureMessage, fileMessage]
		);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
	});

	test('the viewer saves the picture into the photo gallery and says so', async ({ page }) => {
		await page.getByRole('button', { name: pictureName }).click();
		await page.getByRole('dialog').getByRole('button', { name: '다운로드' }).click();

		await expect(page.getByText('사진함에 저장했습니다.')).toBeVisible();

		await expect.poll(async () => (await filesSentTo(page, 'plugin:media-save|save')).map((file) => file.filename)).toEqual([pictureName]);
		const [saved] = await filesSentTo(page, 'plugin:media-save|save');
		expect(saved.mediaType).toBe('image/png');
		expect(await filesSentTo(page, 'plugin:share-sheet|present')).toEqual([]);
	});

	test('a picture the gallery refuses is reported as not saved', async ({ page }) => {
		await refuseCommand(page, 'plugin:media-save|save');
		await page.getByRole('button', { name: pictureName }).click();
		await page.getByRole('dialog').getByRole('button', { name: '다운로드' }).click();

		await expect(page.getByText('저장하지 못했습니다. 다시 시도해 주세요.')).toBeVisible();
		await expect(page.getByText('사진함에 저장했습니다.')).toHaveCount(0);
	});
});

test.describe('messenger attachment download inside the Mac app', () => {
	test.beforeEach(async ({ page }) => {
		await insideTheMacApp(page);
		await mockStore(page);
		await mockDeviceMessenger(
			page,
			reader,
			[{ id: channelID, name: '첨부 채널', kind: 'group', myRole: 'member' }],
			[pictureMessage, fileMessage]
		);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
	});

	test('a file card sends the file to the downloads folder in chunks', async ({ page }) => {
		let downloads = 0;
		page.on('download', () => (downloads += 1));
		await page.getByRole('button', { name: '다운로드' }).click();

		await expect.poll(async () => (await filesSentTo(page, 'plugin:file-save|save')).map((file) => file.filename)).toEqual([fileName]);
		const [saved] = await filesSentTo(page, 'plugin:file-save|save');
		expect(saved).toEqual({ filename: fileName, mediaType: 'application/pdf', text: notesText });
		expect(downloads).toBe(0);
		await expect(page.getByText('저장했습니다.', { exact: true })).toBeVisible();
	});
});
