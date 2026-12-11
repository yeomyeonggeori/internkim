import { expect, test, type Locator, type Page } from '@playwright/test';
import { desktopWidth, phoneWidth } from '../support/screen-widths';
import { openLightboxPicture, spreadTwoFingers } from './lightbox-picture';

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(frame: Locator): Promise<Box> {
	const box = await frame.boundingBox();
	if (!box) throw new Error('The lightbox picture has no box');
	return box;
}

async function settledBoxOf(page: Page, frame: Locator): Promise<Box> {
	let previous = await boxOf(frame);
	await expect
		.poll(async () => {
			await page.waitForTimeout(200);
			const current = await boxOf(frame);
			const moved = Math.abs(current.y - previous.y) + Math.abs(current.height - previous.height);
			previous = current;
			return moved;
		})
		.toBeLessThan(0.5);
	return previous;
}

async function pinchOnTrackpad(page: Page, frame: Locator, wheelDelta: number) {
	const box = await boxOf(frame);
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.keyboard.down('Control');
	await page.mouse.wheel(0, wheelDelta);
	await page.keyboard.up('Control');
}

test.describe('on a desktop', () => {
	const viewportHeight = 900;
	test.use({ locale: 'ko-KR', viewport: { width: desktopWidth, height: viewportHeight } });

	test('a pinch that stops between two slider steps stays where it stopped', async ({ page }) => {
		const frame = await openLightboxPicture(page);
		const zoomLabel = page.getByRole('dialog').getByText(/^\d+%$/);

		await pinchOnTrackpad(page, frame, -13);

		await expect(zoomLabel).toHaveText('114%');
		await page.waitForTimeout(300);
		await expect(zoomLabel).toHaveText('114%');
	});

	test('dragging an enlarged picture moves it and stops at its edge', async ({ page }) => {
		const frame = await openLightboxPicture(page);
		await pinchOnTrackpad(page, frame, -100);
		const before = await settledBoxOf(page, frame);
		expect(before.height).toBeGreaterThan(viewportHeight);
		const grip = { x: desktopWidth / 2, y: viewportHeight / 2 };

		await page.mouse.move(grip.x, grip.y);
		await page.mouse.down();
		await page.mouse.move(grip.x, grip.y - 150, { steps: 5 });
		await page.mouse.up();
		const moved = await settledBoxOf(page, frame);
		expect(moved.y).toBeCloseTo(before.y - 150, 0);
		await expect(page.getByRole('dialog')).toBeVisible();

		await page.mouse.move(grip.x, grip.y);
		await page.mouse.down();
		await page.mouse.move(grip.x, grip.y - 5000, { steps: 5 });
		await page.mouse.up();
		const stopped = await settledBoxOf(page, frame);
		expect(stopped.y + stopped.height).toBeCloseTo(viewportHeight, 0);
	});

	test('scrolling with two fingers moves an enlarged picture', async ({ page }) => {
		const frame = await openLightboxPicture(page);
		await pinchOnTrackpad(page, frame, -100);
		const before = await settledBoxOf(page, frame);

		await page.mouse.wheel(0, 120);

		const moved = await settledBoxOf(page, frame);
		expect(moved.y).toBeCloseTo(before.y - 120, 0);
	});

	test('a trackpad scroll moves an enlarged picture in the next frame instead of easing behind it', async ({ page }) => {
		const frame = await openLightboxPicture(page);
		await pinchOnTrackpad(page, frame, -100);
		const before = await settledBoxOf(page, frame);

		await page.mouse.wheel(0, 120);
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

		const moved = await boxOf(frame);
		expect(moved.y).toBeCloseTo(before.y - 120, 0);
	});

	test('a picture put back to its own size returns to the middle and stays there when enlarged again', async ({ page }) => {
		const frame = await openLightboxPicture(page);
		const atRest = await settledBoxOf(page, frame);
		await pinchOnTrackpad(page, frame, -100);
		const enlarged = await settledBoxOf(page, frame);
		await page.mouse.wheel(0, 120);

		await pinchOnTrackpad(page, frame, 400);

		const restored = await settledBoxOf(page, frame);
		expect(restored.y).toBeCloseTo(atRest.y, 0);

		await pinchOnTrackpad(page, frame, -100);

		const enlargedAgain = await settledBoxOf(page, frame);
		expect(enlargedAgain.y).toBeCloseTo(enlarged.y, 0);
	});
});

test.describe('on a phone', () => {
	test.use({ locale: 'ko-KR', hasTouch: true, isMobile: true, viewport: { width: phoneWidth, height: 844 } });

	test('one finger moves an enlarged picture and keeps the viewer on it', async ({ page }) => {
		const frame = await openLightboxPicture(page);
		const atRest = await boxOf(frame);
		const center = { x: atRest.x + atRest.width / 2, y: atRest.y + atRest.height / 2 };
		await spreadTwoFingers(page, center, 80, 200);
		const session = await page.context().newCDPSession(page);
		const before = await settledBoxOf(page, frame);
		expect(before.height).toBeGreaterThan(atRest.height * 1.5);

		await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] });
		for (const distance of [50, 100, 150]) {
			await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: center.x, y: center.y + distance }] });
		}
		await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

		const moved = await settledBoxOf(page, frame);
		expect(moved.y).toBeCloseTo(before.y + 150, 0);
		await expect(page.getByRole('dialog')).toBeVisible();
	});
});
