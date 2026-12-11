import { describe, expect, test } from 'bun:test';
import { emailRoutePathOf } from '../../src/lib/email-api-address';

describe('the address a Resend SDK asks for', () => {
	test('reaches the email routes from the api host', () => {
		expect(emailRoutePathOf('api.example.test', '/emails')).toBe('/api/v1/emails');
		expect(emailRoutePathOf('API.example.test', '/emails/batch')).toBe('/api/v1/emails/batch');
		expect(emailRoutePathOf('api.example.test', '/emails/5e700000-0000-0000-0000-000000000001')).toBe('/api/v1/emails/5e700000-0000-0000-0000-000000000001');
	});

	test('leaves a company address and other paths alone', () => {
		expect(emailRoutePathOf('example.test', '/emails')).toBeNull();
		expect(emailRoutePathOf('api.example.test', '/emailsfoo')).toBeNull();
		expect(emailRoutePathOf('api.example.test', '/mail')).toBeNull();
	});
});
