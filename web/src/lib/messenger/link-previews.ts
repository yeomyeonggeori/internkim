import { fetchLinkPreview, type LinkPreview } from './messenger-api';

const askedByURL = new Map<string, Promise<LinkPreview | null>>();
const answeredByURL = new Map<string, LinkPreview | null>();

export function answeredLinkPreviewOf(url: string): LinkPreview | null {
	return answeredByURL.get(url) ?? null;
}

export function linkPreviewOf(url: string): Promise<LinkPreview | null> {
	const known = askedByURL.get(url);
	if (known) return known;
	const asked = fetchLinkPreview(url)
		.then((preview) => {
			answeredByURL.set(url, preview);
			return preview;
		})
		.catch((error: unknown) => {
			askedByURL.delete(url);
			throw error;
		});
	askedByURL.set(url, asked);
	return asked;
}
