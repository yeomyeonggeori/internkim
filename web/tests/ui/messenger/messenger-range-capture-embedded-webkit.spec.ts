import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { mockDeviceMessenger } from './messenger-device-mock';

const macAppUserAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const screenPixelRatio = 2;
const rangeMarkerWidth = 24;
const rangeEdgeThickness = 1;
const inkThreshold = 245;
const bandHeightTolerance = 4;

test.use({ browserName: 'webkit', deviceScaleFactor: screenPixelRatio, userAgent: macAppUserAgent });

const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const author = { id: 'person-author', name: '박예시', email: 'author@example.com' };

const messages = [1, 2, 3, 4, 5, 6].map((number) => ({
	id: `message-${number}`,
	sender: author,
	text: `캡처 문장 ${number}`,
	sentAt: `2026-10-07T01:0${number}:00Z`
}));

function row(page: Page, number: number) {
	return page.locator(`[data-message-id="message-${number}"]`);
}

async function inkBandHeights(picture: Buffer): Promise<number[]> {
	const { data, info } = await sharp(picture)
		.flatten({ background: '#ffffff' })
		.raw()
		.toBuffer({ resolveWithObject: true });
	const heights: number[] = [];
	let running = 0;
	for (let y = 0; y < info.height; y += 1) {
		if (pixelRowHasInk(data, info.width, info.channels, y)) {
			running += 1;
			continue;
		}
		if (running > 0) heights.push(running);
		running = 0;
	}
	if (running > 0) heights.push(running);
	return heights;
}

function pixelRowHasInk(data: Buffer, width: number, channels: number, y: number): boolean {
	for (let x = 0; x < width; x += 1) {
		const offset = (y * width + x) * channels;
		if (Math.min(data[offset], data[offset + 1], data[offset + 2]) < inkThreshold) return true;
	}
	return false;
}

async function chosenRowsOnScreen(page: Page, first: number, last: number): Promise<Buffer> {
	const top = await row(page, first).boundingBox();
	const bottom = await row(page, last).boundingBox();
	if (!top || !bottom) throw new Error('the chosen messages are not on screen');
	return page.screenshot({
		clip: {
			x: top.x + rangeMarkerWidth,
			y: top.y + rangeEdgeThickness,
			width: top.width / 2 - rangeMarkerWidth,
			height: bottom.y + bottom.height - top.y - rangeEdgeThickness
		}
	});
}

test('a range saved from the Mac app shows the chosen messages at the size the screen shows them', async ({
	page
}) => {
	await mockDeviceMessenger(
		page,
		reader,
		[{ id: 'channel-capture', name: '캡처 채널', kind: 'group', myRole: 'member' }],
		messages
	);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/messenger?channel=channel-capture');

	await row(page, 2).click({ button: 'right' });
	await page.getByRole('menuitem', { name: '대화 캡처' }).click();
	const bar = page.getByRole('toolbar', { name: '대화 캡처' });
	await row(page, 2).click();
	await row(page, 5).click();
	await expect(bar).toContainText('메시지 4개');

	await bar.hover();
	const onScreen = await inkBandHeights(await chosenRowsOnScreen(page, 2, 5));
	expect(onScreen).toHaveLength(4);

	const download = page.waitForEvent('download');
	await bar.getByRole('button', { name: '저장' }).click();
	const saved = await inkBandHeights(await readFile(await (await download).path()));

	expect(saved).toHaveLength(onScreen.length);
	saved.forEach((height, index) => {
		expect(Math.abs(height - onScreen[index])).toBeLessThanOrEqual(bandHeightTolerance);
	});
	expect(await page.evaluate(() => window.devicePixelRatio)).toBe(screenPixelRatio);
});
