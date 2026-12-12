import { describe, expect, test } from 'bun:test';
import { asksWhoPays, webPathOfModelCall } from '../../../../supabase/functions/_shared/model-gateway-route.ts';

describe('which web path an earlier host reaches through the model gateway function', () => {
	test('a chat, a decision and the model list are carried to the same path on the web app', () => {
		expect(webPathOfModelCall('POST', '/model-gateway/api/v1/chat/completions')).toBe('/api/v1/chat/completions');
		expect(webPathOfModelCall('POST', '/functions/v1/model-gateway/api/alpha/decisions')).toBe('/api/alpha/decisions');
		expect(webPathOfModelCall('GET', '/model-gateway/api/v1/models/')).toBe('/api/v1/models');
	});

	test('anything else is carried nowhere', () => {
		expect(webPathOfModelCall('POST', '/model-gateway')).toBeNull();
		expect(webPathOfModelCall('POST', '/model-gateway/api/v1/keys')).toBeNull();
		expect(webPathOfModelCall('GET', '/model-gateway/api/v1/chat/completions')).toBeNull();
	});

	test('who pays is answered by the function itself and carried nowhere', () => {
		expect(asksWhoPays('POST', '/functions/v1/model-gateway/payer')).toBe(true);
		expect(asksWhoPays('POST', '/model-gateway/payer/')).toBe(true);
		expect(asksWhoPays('GET', '/model-gateway/payer')).toBe(false);
		expect(webPathOfModelCall('POST', '/model-gateway/payer')).toBeNull();
	});
});
