import { readFileSync } from 'node:fs';
import { expect, type Page, type Route, type WebSocketRoute } from '@playwright/test';
import { readerExternalID, signInToTheCompanyApp, type Conversation } from './company-app-fixture';
import { waitForHydration } from '../support/hydration';

const videoChannel: Conversation = { id: 'channel-sending-video', name: '영상 채널', kind: 'group', isPrivate: false, participantExternalIDs: [readerExternalID] };

export type StoredAttachment = { filename: string; contentType: string; bytes: Buffer };

export const storeUploads = 'http://127.0.0.1:56801/storage/v1/object/asset/**';

export function storedAttachmentOf(route: Route): StoredAttachment {
	const request = route.request();
	const metadata = request.headers()['x-metadata'] ?? '';
	const { filename = '' }: { filename?: string } = metadata ? JSON.parse(Buffer.from(metadata, 'base64').toString('utf8')) : {};
	return { filename, contentType: request.headers()['content-type'] ?? '', bytes: request.postDataBuffer() ?? Buffer.alloc(0) };
}

export async function openVideoChannel(page: Page): Promise<{ stored: Promise<StoredAttachment> }> {
	await page.setViewportSize({ width: 1280, height: 800 });
	const sockets: WebSocketRoute[] = [];
	await signInToTheCompanyApp(page, { conversations: [videoChannel], sockets });
	let resolveStored: (attachment: StoredAttachment) => void = () => {};
	const stored = new Promise<StoredAttachment>((resolve) => (resolveStored = resolve));
	await page.route(storeUploads, async (route) => {
		resolveStored(storedAttachmentOf(route));
		await route.fulfill({ json: { Key: 'asset/stored' } });
	});
	await page.goto(`/messenger?channel=${videoChannel.id}`);
	await waitForHydration(page);
	return { stored };
}

export async function attachFile(page: Page, name: string, mimeType: string, buffer: Buffer): Promise<void> {
	await page.locator('.channel-composer input[type="file"]').first().setInputFiles([{ name, mimeType, buffer }]);
}

export async function sendFixtureVideo(page: Page, name: string, mimeType: string): Promise<StoredAttachment> {
	const { stored } = await openVideoChannel(page);
	await attachFile(page, name, mimeType, readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
	await page.getByRole('button', { name: '보내기' }).click();
	return stored;
}

function topLevelBoxesOf(bytes: Buffer): string[] {
	const boxes: string[] = [];
	let offset = 0;
	while (offset + 8 <= bytes.length) {
		const size = bytes.readUInt32BE(offset);
		boxes.push(bytes.toString('latin1', offset + 4, offset + 8));
		if (size < 8) break;
		offset += size;
	}
	return boxes;
}

export function expectStoredVideo(attachment: StoredAttachment): void {
	const bytes = attachment.bytes;
	const boxes = topLevelBoxesOf(bytes);
	expect(attachment.contentType).toBe('video/mp4');
	expect(attachment.filename.endsWith('.mp4')).toBe(true);
	expect(bytes.toString('latin1', 8, 12)).not.toBe('qt  ');
	expect(boxes.indexOf('moov')).toBeGreaterThan(-1);
	expect(boxes.indexOf('moov')).toBeLessThan(boxes.indexOf('mdat'));
	expect(bytes.includes(Buffer.from('avc1'))).toBe(true);
	expect(bytes.includes(Buffer.from('hvc1'))).toBe(false);
	expect(bytes.includes(Buffer.from('mp4a'))).toBe(true);
}
