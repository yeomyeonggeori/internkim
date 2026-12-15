import { withoutPictureMetadata } from '../../../../.dependency/blueclaw/chatd/src/picture/metadata.ts';
import { encodeCanvasAsWebP } from './encode-webp';

export type PictureBounds = { maxDimension: number; quality: number };

const redrawnPictureTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

const extensionOf = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' };

export async function cleanPictureOf(chosen: File, bounds: PictureBounds): Promise<File> {
	const picture = redrawnPictureTypes.has(chosen.type) ? await redrawn(chosen, bounds) : chosen;
	const clean = await withoutEmbeddedMetadata(picture);
	return clean === picture ? picture : new File([clean], picture.name, { type: picture.type });
}

export async function withoutEmbeddedMetadata(file: Blob): Promise<Blob> {
	if (!file.type.startsWith('image/')) return file;
	const original = new Uint8Array(await file.arrayBuffer());
	const { bytes } = withoutPictureMetadata(original);
	return bytes === original ? file : new Blob([bytes], { type: file.type });
}

async function redrawn(chosen: File, { maxDimension, quality }: PictureBounds): Promise<File> {
	const bitmap = await createImageBitmap(chosen);
	const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	const context = canvas.getContext('2d');
	if (!context) throw new Error('canvas 2d context unavailable');
	context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	const fallbackType = chosen.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
	const { blob, contentType } = await encodeCanvasAsWebP(canvas, { quality, fallbackType });
	const baseName = chosen.name.replace(/\.[^.]+$/, '') || 'image';
	return new File([blob], `${baseName}.${extensionOf[contentType]}`, { type: contentType });
}
