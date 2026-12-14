const cacheName = 'person-picture-files';

const shownURLOfPath = new Map<string, string>();

export async function keptPictureFiles(paths: string[]): Promise<Map<string, string>> {
	const shown = new Map<string, string>();
	const cache = await openPictureFiles();
	if (!cache) return shown;
	await Promise.all(
		paths.map(async (path) => {
			const kept = shownURLOfPath.get(path) ?? (await keptPictureFile(cache, path));
			if (kept) shown.set(path, kept);
		})
	);
	return shown;
}

export async function keepPictureFile(path: string, signedURL: string): Promise<string> {
	const cache = await openPictureFiles();
	if (!cache) return signedURL;
	const response = await fetch(signedURL);
	if (!response.ok) throw new Error(`the picture at ${path} answered ${response.status}`);
	const picture = await response.blob();
	if (!picture.type.startsWith('image/')) throw new Error(`the picture at ${path} is ${picture.type}, not an image`);
	await cache.put(fileKeyOf(path), new Response(picture, { headers: { 'Content-Type': picture.type } }));
	return shownURLOf(path, picture);
}

export async function forgetPictureFiles(): Promise<void> {
	for (const shown of shownURLOfPath.values()) URL.revokeObjectURL(shown);
	shownURLOfPath.clear();
	if (typeof caches === 'undefined') return;
	await caches.delete(cacheName);
}

async function keptPictureFile(cache: Cache, path: string): Promise<string> {
	const kept = await cache.match(fileKeyOf(path));
	return kept ? shownURLOf(path, await kept.blob()) : '';
}

async function openPictureFiles(): Promise<Cache | null> {
	if (typeof caches === 'undefined' || typeof location === 'undefined') return null;
	return caches.open(cacheName);
}

function fileKeyOf(path: string): string {
	return new URL(`/person-picture-file/${encodeURIComponent(path)}`, location.origin).href;
}

function shownURLOf(path: string, picture: Blob): string {
	const shown = URL.createObjectURL(picture);
	shownURLOfPath.set(path, shown);
	return shown;
}
