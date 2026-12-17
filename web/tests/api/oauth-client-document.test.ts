import { describe, expect, test } from 'bun:test';
import { GET } from '../../src/routes/oauth/client.json/+server';
import { clientMetadataDocumentPath } from '../../src/lib/server/oauth-client';

const zone = 'https://intern.example.com';

describe('the OAuth client metadata document', () => {
	test('names as its client the address it is served at, as a client ID metadata document must', async () => {
		const response = GET({ url: new URL(zone + clientMetadataDocumentPath) });

		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ client_id: zone + '/oauth/client.json' });
	});

	test('sends a person back to the callback page on the same address after they consent', async () => {
		const document = await GET({ url: new URL(zone + clientMetadataDocumentPath) }).json();

		expect(document).toMatchObject({
			redirect_uris: [zone + '/connect/callback'],
			grant_types: ['authorization_code', 'refresh_token'],
			response_types: ['code'],
			token_endpoint_auth_method: 'none'
		});
	});
});
