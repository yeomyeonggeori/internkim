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
const vp8xICCPFlag = 0x20;
const vp8xEXIFFlag = 0x08;
const vp8xXMPFlag = 0x04;
const vp8xMetadataMask = vp8xICCPFlag | vp8xEXIFFlag | vp8xXMPFlag;

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), type, quality);
	});
}

/**
 * Encodes a canvas to WebP when supported by the browser (verified via the
 * returned Blob MIME type), falling back cleanly to PNG or JPEG otherwise.
 */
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

function fourCC(bytes: Uint8Array, offset: number): string {
	return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

/**
 * Strips EXIF, XMP, and ICCP chunks from a RIFF/WebP container while keeping
 * VP8X feature flags and RIFF payload size valid.
 */
export function withoutWebPMetadata(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
	if (bytes.length < riffHeaderLength) return bytes;
	if (fourCC(bytes, 0) !== 'RIFF' || fourCC(bytes, 8) !== 'WEBP') return bytes;

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const keptChunks: Uint8Array<ArrayBuffer>[] = [];
	let strippedAny = false;
	let offset = riffHeaderLength;

	while (offset + webpChunkHeaderLength <= bytes.length) {
		const id = fourCC(bytes, offset);
		const size = view.getUint32(offset + 4, true);
		const paddedSize = size + (size & 1);
		const chunkEnd = offset + webpChunkHeaderLength + paddedSize;
		if (chunkEnd > bytes.length) return bytes;

		if (webpMetadataChunks.has(id)) {
			strippedAny = true;
		} else if (id === 'VP8X' && size >= 1) {
			const copy = new Uint8Array(bytes.subarray(offset, chunkEnd));
			copy[webpChunkHeaderLength] &= ~vp8xMetadataMask;
			keptChunks.push(copy);
		} else {
			keptChunks.push(bytes.subarray(offset, chunkEnd));
		}
		offset = chunkEnd;
	}

	if (!strippedAny) return bytes;

	const payloadLength = keptChunks.reduce((sum, chunk) => sum + chunk.length, 0);
	const output = new Uint8Array(riffHeaderLength + payloadLength);
	output.set(bytes.subarray(0, riffHeaderLength), 0);
	new DataView(output.buffer).setUint32(4, 4 + payloadLength, true);
	let cursor = riffHeaderLength;
	for (const chunk of keptChunks) {
		output.set(chunk, cursor);
		cursor += chunk.length;
	}
	return output;
}
