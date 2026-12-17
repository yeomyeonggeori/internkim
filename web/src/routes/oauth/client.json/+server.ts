import { json } from '@sveltejs/kit';
import { clientMetadataDocumentAt } from '$lib/server/oauth-client';

export function GET({ url }: { url: URL }): Response {
	return json(clientMetadataDocumentAt(url.origin), { headers: { 'Cache-Control': 'public, max-age=300' } });
}
