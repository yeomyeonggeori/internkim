import { BoundedLRUCache } from '$lib/cache/scoped-cache';
import { renderGradient, toSeed, type Pattern } from './engine';

export { BoundedLRUCache };

export const gradientAvatarCacheLimit = 256;
export const gradientMinimumDetailSize = 96;

type CachedSurface = HTMLCanvasElement | OffscreenCanvas;

const surfaceCache = new BoundedLRUCache<CachedSurface>(gradientAvatarCacheLimit);
const dataURLCache = new BoundedLRUCache<string>(gradientAvatarCacheLimit);

export function bucketGradientSize(size: number): number {
	if (size <= 64) return 64;
	if (size <= 96) return 96;
	if (size <= 128) return 128;
	if (size <= 192) return 192;
	return 256;
}

export function gradientCacheKey(seed: number | string, bucketedSize: number, pattern: Pattern): string {
	return `${toSeed(seed)}:${bucketedSize}:${pattern}`;
}

function createSurface(size: number): CachedSurface | null {
	if (typeof document !== 'undefined') {
		const canvas = document.createElement('canvas');
		canvas.width = size;
		canvas.height = size;
		return canvas;
	}
	if (typeof OffscreenCanvas !== 'undefined') {
		return new OffscreenCanvas(size, size);
	}
	return null;
}

export function cachedGradientCanvas(
	seed: number | string,
	pattern: Pattern,
	requestedSize: number,
	renderer: typeof renderGradient = renderGradient
): CachedSurface | null {
	const numericSeed = toSeed(seed);
	const bucketedSize = bucketGradientSize(requestedSize);
	const key = gradientCacheKey(numericSeed, bucketedSize, pattern);
	const existing = surfaceCache.get(key);
	if (existing) return existing;

	const surface = createSurface(bucketedSize);
	if (!surface) return null;
	const context = surface.getContext('2d');
	if (!context) return null;

	renderer(surface, numericSeed, {
		pattern,
		displaySize: Math.max(bucketedSize, gradientMinimumDetailSize)
	});
	surfaceCache.set(key, surface);
	return surface;
}

export function cachedGradientDataURL(
	seed: number | string,
	pattern: Pattern,
	requestedSize: number,
	renderer: typeof renderGradient = renderGradient
): string {
	const numericSeed = toSeed(seed);
	const bucketedSize = bucketGradientSize(requestedSize);
	const key = gradientCacheKey(numericSeed, bucketedSize, pattern);
	const existing = dataURLCache.get(key);
	if (existing) return existing;

	const surface = cachedGradientCanvas(numericSeed, pattern, bucketedSize, renderer);
	if (!surface || !('toDataURL' in surface) || typeof surface.toDataURL !== 'function') return '';
	const dataURL = surface.toDataURL('image/png');
	if (!dataURL.startsWith('data:image/')) return '';
	dataURLCache.set(key, dataURL);
	return dataURL;
}

export function clearGradientAvatarCache(): void {
	surfaceCache.clear();
	dataURLCache.clear();
}

export function gradientAvatarCacheSize(): number {
	return surfaceCache.size;
}
