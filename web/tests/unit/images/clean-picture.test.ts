import { describe, expect, test } from 'bun:test';
import { cleanPictureOf } from '../../../src/lib/images/clean-picture';

const bounds = { maxDimension: 64, quality: 0.85 };
const onePixelGIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const endOfColourTable = 19;

function gifSaying(comment: string): File {
	const extension = Buffer.from([0x21, 0xfe, comment.length, ...Buffer.from(comment), 0]);
	return new File([onePixelGIF.subarray(0, endOfColourTable), extension, onePixelGIF.subarray(endOfColourTable)], 'dance.gif', { type: 'image/gif' });
}

describe('a chosen file the browser does not draw again', () => {
	test('is a GIF that keeps its frames and loses its comment', async () => {
		const clean = await cleanPictureOf(gifSaying('taken at the office'), bounds);

		expect(Buffer.from(await clean.arrayBuffer())).toEqual(onePixelGIF);
		expect({ name: clean.name, type: clean.type }).toEqual({ name: 'dance.gif', type: 'image/gif' });
	});

	test.each(['image/svg+xml', 'image/avif', 'image/heic', 'application/pdf'])('is the same file as %s', async (type) => {
		const chosen = new File(['<svg/>'], 'chosen', { type });

		expect(await cleanPictureOf(chosen, bounds)).toBe(chosen);
	});
});
