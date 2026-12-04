export type EncodedCanvasImage = {
	blob: Blob;
	contentType: 'image/webp' | 'image/png' | 'image/jpeg';
};

export type EncodeCanvasWebPOptions = {
	quality?: number;
	fallbackType?: 'image/png' | 'image/jpeg';
};

const riffHeaderLength = 12;
const webpChunkHeaderLength = 8;
const webpMetadataChunks = new Set(['EXIF', 'XMP ', 'ICCP']);
const vp8xMetadataMask = 0x20 | 0x08 | 0x04;

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), type, quality);
	});
}

export async function encodeCanvasAsWebP(
	canvas: HTMLCanvasElement,
	options: EncodeCanvasWebPOptions = {}
): Promise<EncodedCanvasImage> {
	const quality = options.quality ?? 0.85;
	const fallbackType = options.fallbackType ?? 'image/jpeg';

	const webp = await canvasBlob(canvas, 'image/webp', quality);
	if (webp && webp.type === 'image/webp') {
		return { blob: webp, contentType: 'image/webp' };
	}

	const fallback = await canvasBlob(canvas, fallbackType, 0.9);
	if (!fallback) throw new Error('canvas encode failed');
	return { blob: fallback, contentType: fallbackType };
}

function fourCharacterCode(bytes: Uint8Array, offset: number): string {
	return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

function assembleWebP(header: Uint8Array<ArrayBuffer>, chunks: Uint8Array<ArrayBuffer>[]): Uint8Array<ArrayBuffer> {
	const payloadLength = chunks.reduce((total, chunk) => total + chunk.length, 0);
	const output = new Uint8Array(riffHeaderLength + payloadLength);
	output.set(header, 0);
	new DataView(output.buffer).setUint32(4, 4 + payloadLength, true);
	let cursor = riffHeaderLength;
	for (const chunk of chunks) {
		output.set(chunk, cursor);
		cursor += chunk.length;
	}
	return output;
}

export function withoutWebPMetadata(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
	if (bytes.length < riffHeaderLength) return bytes;
	if (fourCharacterCode(bytes, 0) !== 'RIFF' || fourCharacterCode(bytes, 8) !== 'WEBP') return bytes;

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const keptChunks: Uint8Array<ArrayBuffer>[] = [];
	let strippedAny = false;
	let offset = riffHeaderLength;

	while (offset + webpChunkHeaderLength <= bytes.length) {
		const chunkID = fourCharacterCode(bytes, offset);
		const size = view.getUint32(offset + 4, true);
		const chunkEnd = offset + webpChunkHeaderLength + size + (size & 1);
		if (chunkEnd > bytes.length) return bytes;

		if (webpMetadataChunks.has(chunkID)) {
			strippedAny = true;
		} else if (chunkID === 'VP8X' && size >= 1) {
			const copy = new Uint8Array(bytes.subarray(offset, chunkEnd));
			copy[webpChunkHeaderLength] &= ~vp8xMetadataMask;
			keptChunks.push(copy);
		} else {
			keptChunks.push(bytes.subarray(offset, chunkEnd));
		}
		offset = chunkEnd;
	}

	return strippedAny ? assembleWebP(bytes.subarray(0, riffHeaderLength), keptChunks) : bytes;
}
