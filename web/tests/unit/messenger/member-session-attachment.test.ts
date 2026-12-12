import { describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pictureAttachmentOf } from '../../../src/lib/components/channel/picture-metadata';
import { outgoingAttachmentOf } from '../../../../tools/native-install-member-attachment';

function chunk(kind: string, data: Uint8Array): Uint8Array {
	const bytes = new Uint8Array(12 + data.length);
	const view = new DataView(bytes.buffer);
	view.setUint32(0, data.length);
	bytes.set(new TextEncoder().encode(kind), 4);
	bytes.set(data, 8);
	return bytes;
}

function joined(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
	const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		result.set(part, offset);
		offset += part.length;
	}
	return result;
}

const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const header = chunk('IHDR', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]));
const pixels = chunk('IDAT', new Uint8Array([0x78, 0x9c, 0x63, 0xf8, 0xff, 0xff, 0x3f, 0x00, 0x05, 0xfe, 0x02, 0xfe]));
const end = chunk('IEND', new Uint8Array());
const text = chunk('tEXt', new TextEncoder().encode('Comment\0taken on the office printer'));

function aPictureOnDisk(bytes: Uint8Array): string {
	const path = join(mkdtempSync(join(tmpdir(), 'member-session-')), 'picture.png');
	writeFileSync(path, bytes);
	return path;
}

async function bytesOf(blob: Blob): Promise<number[]> {
	return [...new Uint8Array(await blob.arrayBuffer())];
}

describe("the rig's member session sends a picture as the browser's composer does", () => {
	test('a picture carrying a text chunk leaves without it, byte for byte what the composer sends', async () => {
		const picture = joined([signature, header, text, pixels, end]);
		const sent = await outgoingAttachmentOf({ path: aPictureOnDisk(picture), filename: 'seam.png', contentType: 'image/png' });
		const composed = pictureAttachmentOf('seam.png', 'image/png', picture);

		expect(await bytesOf(sent.content)).toEqual(await bytesOf(composed.content));
		expect(await bytesOf(sent.content)).toEqual([...joined([signature, header, pixels, end])]);
		expect({ filename: sent.filename, contentType: sent.contentType }).toEqual({ filename: composed.filename, contentType: composed.contentType });
	});

	test('a file the composer does not re-encode leaves as it is', async () => {
		const document = new TextEncoder().encode('%PDF-1.7 minutes');
		const sent = await outgoingAttachmentOf({ path: aPictureOnDisk(document), filename: 'minutes.pdf', contentType: 'application/pdf' });

		expect(await bytesOf(sent.content)).toEqual([...document]);
		expect(sent.filename).toBe('minutes.pdf');
	});
});
