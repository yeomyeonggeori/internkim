import { expect, test, type Page } from '@playwright/test';
import { mockDeviceMessenger } from './messenger-device-mock';
import { desktopWidth } from '../support/screen-widths';

const channelID = 'image-loading-channel';
const reader = { id: 'image-reader', email: 'reader@example.com' };
const author = { id: 'image-author', name: '이샘플' };
const pictureURL = '/image-loading-fixture/portrait.svg';
const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960"><rect width="540" height="960" fill="#777d76"/><rect y="560" width="540" height="400" fill="#d4cfc4"/><rect x="120" y="250" width="300" height="430" rx="16" fill="#466baa"/><circle cx="270" cy="450" r="90" fill="#b7cde5"/><path d="M80 840L230 570L330 635L210 960H80" fill="#c99f81"/></svg>';
const cachedPicture = `data:image/svg+xml,${encodeURIComponent(picture)}`;

async function mockChannel(page: Page, source = pictureURL, dimensions: { widthPixels?: number; heightPixels?: number } = { widthPixels: 540, heightPixels: 960 }) {
	await mockDeviceMessenger(page, reader, [{ id: channelID, name: '사진 대화', kind: 'group', myRole: 'member' }], [
		{
			id: 'image-message', sender: author, text: '', sentAt: '2026-10-06T02:00:00Z',
			attachments: [{ kind: 'image', url: source, source, filename: 'sample-photo.svg', ...dimensions }],
			thread: { replyCount: 1, lastReplyAt: '2026-10-06T02:01:00Z', participants: [reader] }
		},
		{ id: 'image-reply', threadRootId: 'image-message', sender: reader, text: '사진 확인했어요', sentAt: '2026-10-06T02:01:00Z' }
	]);
	await page.route('**/agent/api/person-pictures', route => route.fulfill({ json: {} }));
	await page.route('**/agent/api/custom-emoji', route => route.fulfill({ json: { emojis: [] } }));
}

test.use({ locale: 'ko-KR', colorScheme: 'dark', contextOptions: { reducedMotion: 'reduce' } });

test('a failed image settles to a visible fallback without a perpetual skeleton', async ({ page }) => {
	await mockChannel(page);
	await page.route(`**${pictureURL}`, route => route.fulfill({ status: 404, body: 'Missing image' }));
	await page.goto(`/messenger?channel=${channelID}`);
	const frame = page.locator('[data-loading-image]').first();
	await expect(frame).toHaveAttribute('data-loading-image', 'error');
	await expect(frame.getByRole('img', { name: 'sample-photo.svg: 이미지를 불러올 수 없어요' })).toBeVisible();
	await expect(frame.locator('[data-slot="skeleton"]')).toHaveCount(0);
	await expect(frame).toHaveAttribute('aria-busy', 'false');
});

test('a lightbox opened from a thread takes clicks instead of the thread behind it', async ({ page }) => {
	await page.setViewportSize({ width: desktopWidth, height: 700 });
	await mockChannel(page, cachedPicture);
	await page.goto(`/messenger?channel=${channelID}`);
	await page.getByRole('button', { name: /1개 답글/ }).click();
	const thread = page.getByRole('dialog', { name: '글타래' });
	await thread.getByRole('button', { name: 'sample-photo.svg', exact: true }).click();
	const lightbox = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: '다운로드' }) });
	const frame = lightbox.locator('[data-loading-image]');
	await expect(frame).toHaveAttribute('data-loading-image', 'loaded');
	await frame.click();
	await expect(frame).toBeVisible();
	await page.mouse.click(10, 690);
	await expect(frame).toHaveCount(0);
	await expect(thread).toBeVisible();
});
