import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../support/in-its-own-process';

describe('preconnectTagsFor', () => {
	test('maps wss/ws gateway URLs to https/http preconnect origins and deduplicates', async () => {
		const output = await runInItsOwnProcess(new URL('./preconnect-tags.fixture.ts', import.meta.url), 'script');
		expect(JSON.parse(output)).toEqual({
			httpsAndWss:
				'<link rel="preconnect" href="https://db.example.com" crossorigin /><link rel="preconnect" href="https://gw.example.com" crossorigin />',
			wsMapsToHttp: '<link rel="preconnect" href="http://localhost:8080" crossorigin />',
			dedupesMappedOrigin: '<link rel="preconnect" href="https://gw.example.com" crossorigin />',
			ignoresInvalid: ''
		});
	}, ownProcessTimeoutMilliseconds);
});
