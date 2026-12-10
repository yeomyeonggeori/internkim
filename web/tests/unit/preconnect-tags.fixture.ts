import { mock } from 'bun:test';

mock.module('$app/environment', () => ({ building: false }));
mock.module('$app/server', () => ({ getRequestEvent: () => ({ locals: { locale: 'ko' } }) }));
mock.module('$lib/i18n/locale.svelte', () => ({ readLocaleFromRequest: () => undefined }));
mock.module('$env/dynamic/private', () => ({ env: {} }));
mock.module('$lib/server/initial-mode-script', () => ({ withInitialModeScript: (html: string) => html }));

const { preconnectTagsFor } = await import('../../src/hooks.server');

console.log(
	JSON.stringify({
		httpsAndWss: preconnectTagsFor(['https://db.example.com/rest/v1', 'wss://gw.example.com/ws']),
		wsMapsToHttp: preconnectTagsFor(['ws://localhost:8080/ws']),
		dedupesMappedOrigin: preconnectTagsFor(['https://gw.example.com', 'wss://gw.example.com:443/ws']),
		ignoresInvalid: preconnectTagsFor(['', '   ', '/relative', 'ftp://files.example.com'])
	})
);
