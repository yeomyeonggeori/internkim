import { describe, expect, mock, test } from 'bun:test';
import type { Cookies } from '@sveltejs/kit';

mock.module('$app/server', () => ({ getRequestEvent: () => ({ locals: { locale: 'ko' } }) }));

const { localeOfRequest } = await import('../../../src/lib/server/request-locale');

function localeServed(pathname: string, visitor: { chosen?: string; acceptLanguage?: string } = {}) {
	const headers = visitor.acceptLanguage ? { 'accept-language': visitor.acceptLanguage } : undefined;
	const cookies = { get: () => visitor.chosen } as unknown as Cookies;
	return localeOfRequest(new Request(`https://intern.kim${pathname}`, { headers }), cookies);
}

describe('the language an address is served in', () => {
	test('the English address is English for a crawler that names no language', () => {
		expect(localeServed('/en')).toBe('en');
		expect(localeServed('/en/mini')).toBe('en');
	});

	test('the English address is English whatever the visitor chose or reads', () => {
		expect(localeServed('/en', { chosen: 'ko', acceptLanguage: 'ko-KR' })).toBe('en');
	});

	test('every other address still follows the visitor', () => {
		expect(localeServed('/')).toBe('ko');
		expect(localeServed('/', { acceptLanguage: 'en-US' })).toBe('en');
		expect(localeServed('/mini', { chosen: 'en', acceptLanguage: 'ko-KR' })).toBe('en');
	});
});
