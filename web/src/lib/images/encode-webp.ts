export type EncodedCanvasImage = {
	blob: Blob;
	contentType: 'image/webp' | 'image/png' | 'image/jpeg';
};

export type EncodeCanvasWebPOptions = {
	quality?: number;
	fallbackType?: 'image/png' | 'image/jpeg';
};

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
