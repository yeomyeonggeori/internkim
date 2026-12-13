const cacheName = 'person-picture-files';

const shownURLOfAvatar = new Map<string, string>();

export async function keptPictureFiles(avatarURLs: string[]): Promise<Map<string, string>> {
	const cache = await openPictureFiles();
	const shown = new Map<string, string>();
	if (!cache) return shown;
	await Promise.all(
		avatarURLs.map(async (avatarURL) => {
			const known = shownURLOfAvatar.get(avatarURL);
			if (known) return shown.set(avatarURL, known);
			const kept = await cache.match(fileKeyOf(avatarURL));
			if (!kept) return;
			shown.set(avatarURL, shownURLOf(avatarURL, await kept.blob()));
		})
	);
	return shown;
}

export async function keepPictureFiles(signedURLOfAvatar: Map<string, string>): Promise<Map<string, string>> {
	const shown = new Map<string, string>();
	await Promise.all(
		[...signedURLOfAvatar].map(async ([avatarURL, signedURL]) => {
			try {
				const file = await keepPictureFile(avatarURL, signedURL);
				if (file) shown.set(avatarURL, file);
			} catch (failure) {
				console.warn('a person picture could not be kept on this device', { avatarURL, failure });
			}
		})
	);
	return shown;
}

async function keepPictureFile(avatarURL: string, signedURL: string): Promise<string> {
	const known = shownURLOfAvatar.get(avatarURL);
	if (known) return known;
	const cache = await openPictureFiles();
	if (!cache) return '';
	const response = await fetch(signedURL);
	if (!response.ok) throw new Error(`the picture at ${avatarURL} answered ${response.status}`);
	const picture = await response.blob();
	if (!picture.type.startsWith('image/')) throw new Error(`the picture at ${avatarURL} is ${picture.type}, not an image`);
	await cache.put(fileKeyOf(avatarURL), new Response(picture, { headers: { 'Content-Type': picture.type } }));
	return shownURLOf(avatarURL, picture);
}

export async function forgetPictureFiles(): Promise<void> {
	for (const shown of shownURLOfAvatar.values()) URL.revokeObjectURL(shown);
	shownURLOfAvatar.clear();
	if (typeof caches === 'undefined') return;
	await caches.delete(cacheName);
}

async function openPictureFiles(): Promise<Cache | null> {
	if (typeof caches === 'undefined' || typeof location === 'undefined') return null;
	return caches.open(cacheName);
}

function fileKeyOf(avatarURL: string): string {
	return new URL(`/person-picture-file/${encodeURIComponent(avatarURL)}`, location.origin).href;
}

function shownURLOf(avatarURL: string, picture: Blob): string {
	const shown = URL.createObjectURL(picture);
	shownURLOfAvatar.set(avatarURL, shown);
	return shown;
}
