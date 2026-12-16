import { expect, test, type Locator, type Page } from '@playwright/test';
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

async function settledBox(element: Locator) {
	await element.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
	return element.boundingBox();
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

	test('the viewer closes on Escape', async ({ page }) => {
		await page.getByRole('button', { name: pictureName }).click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('the viewer picture menu downloads the picture under its own name', async ({ page }) => {
		await page.getByRole('button', { name: pictureName }).click();
		const viewer = page.getByRole('dialog');
		await viewer.locator('img').click({ button: 'right' });
		const downloadItem = page.getByRole('menuitem', { name: '사진 다운로드' });
		await expect(page.getByRole('menuitem', { name: '사진 복사' })).toBeVisible();
		const downloading = page.waitForEvent('download');
		await downloadItem.click();
		expect((await downloading).suggestedFilename()).toBe(pictureName);
	});

	test('the viewer picture menu keeps its size when the picture is zoomed', async ({ page }) => {
		await page.getByRole('button', { name: pictureName }).click();
		const viewer = page.getByRole('dialog');
		const picture = viewer.locator('img');
		await picture.click({ button: 'right' });
		const unzoomed = await settledBox(page.getByRole('menu'));
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menu')).toHaveCount(0);

		await viewer.getByRole('button', { name: '확대' }).click();
		await expect(viewer.getByText('110%')).toBeVisible();
		await picture.click({ button: 'right' });
		const zoomed = await settledBox(page.getByRole('menu'));
		if (!unzoomed || !zoomed) throw new Error('the picture menu has no layout box');
		expect(zoomed.width).toBeCloseTo(unzoomed.width, 0);
	});

	test('the message menu downloads the picture under its own name', async ({ page }) => {
		await page.locator('img[data-message-picture]').click({ button: 'right' });
		const downloading = page.waitForEvent('download');
		await page.getByRole('menuitem', { name: '사진 다운로드' }).click();
		expect((await downloading).suggestedFilename()).toBe(pictureName);
	});

	test('a file card downloads the file under its own name', async ({ page }) => {
		const downloading = page.waitForEvent('download');
		await page.getByRole('button', { name: '다운로드' }).click();
		expect((await downloading).suggestedFilename()).toBe(fileName);
	});
});

test.describe('a file the messenger cannot preview', () => {
	const archiveName = '회의 자료.zip';
	const archiveMessage = {
		id: 'message-archive',
		sender: author,
		text: '',
		sentAt: '2026-10-07T01:10:00Z',
		attachments: [
			{
				kind: 'file',
				url: 'meeting-archive',
				source: `${storeOrigin}/object/sign/asset/meeting-archive.zip?token=sample`,
				filename: archiveName,
				mimeType: 'application/zip',
				sizeBytes: 4096
			}
		]
	};

	test.beforeEach(async ({ page }) => {
		await mockStore(page);
		await mockDeviceMessenger(page, reader, [{ id: channelID, name: '첨부 채널', kind: 'group', myRole: 'member' }], [archiveMessage]);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/messenger?channel=${channelID}`);
	});

	test('downloads from its title the way its download button does', async ({ page }) => {
		const downloading = page.waitForEvent('download');
		await page.getByRole('button', { name: archiveName, exact: true }).click();
		expect((await downloading).suggestedFilename()).toBe(archiveName);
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

	test('a file card hands the file to the share sheet', async ({ page }) => {
		await page.getByRole('button', { name: '다운로드' }).click();

		await expect.poll(async () => (await filesSentTo(page, 'plugin:share-sheet|present')).map((file) => file.filename)).toEqual([fileName]);
		const [shared] = await filesSentTo(page, 'plugin:share-sheet|present');
		expect(shared).toEqual({ filename: fileName, mediaType: 'application/pdf', text: notesText });
		expect(await filesSentTo(page, 'plugin:media-save|save')).toEqual([]);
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

	test('the viewer sends the picture to the downloads folder', async ({ page }) => {
		await page.getByRole('button', { name: pictureName }).click();
		await page.getByRole('dialog').getByRole('button', { name: '다운로드' }).click();

		await expect.poll(async () => (await filesSentTo(page, 'plugin:file-save|save')).map((file) => file.filename)).toEqual([pictureName]);
		const [saved] = await filesSentTo(page, 'plugin:file-save|save');
		expect(saved.mediaType).toBe('image/png');
	});
});
