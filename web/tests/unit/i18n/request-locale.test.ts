import { describe, expect, mock, test } from 'bun:test';

mock.module('$app/server', () => ({ getRequestEvent: () => ({ locals: { locale: 'ko' } }) }));

const { englishAddressFor, localeOfRequest } = await import('../../../src/lib/server/request-locale');

type Visitor = { chosen?: string; acceptLanguage?: string };

function asking(pathname: string, { chosen, acceptLanguage }: Visitor) {
	const headers = acceptLanguage ? { 'accept-language': acceptLanguage } : undefined;
	return [new Request(`https://example.com${pathname}`, { headers }), { get: () => chosen }] as const;
}

const localeServed = (pathname: string, visitor: Visitor = {}) => localeOfRequest(...asking(pathname, visitor));
const movedTo = (pathname: string, visitor: Visitor = {}) => englishAddressFor(...asking(pathname, visitor));

const readsEnglish = { acceptLanguage: 'en-US,en;q=0.9' };
const readsKorean = { acceptLanguage: 'ko-KR' };

describe('the language an address is served in', () => {
	test('a public page is served in the language of its address, whoever asks', () => {
		for (const visitor of [{}, readsEnglish, readsKorean, { ...readsKorean, chosen: 'en' }]) {
			expect(localeServed('/', visitor)).toBe('ko');
			expect(localeServed('/mini', visitor)).toBe('ko');
			expect(localeServed('/en', visitor)).toBe('en');
			expect(localeServed('/en/mini', visitor)).toBe('en');
		}
	});

	test('every other address follows the visitor', () => {
		expect(localeServed('/samplecompany')).toBe('ko');
		expect(localeServed('/samplecompany', readsEnglish)).toBe('en');
		expect(localeServed('/privacy', { ...readsKorean, chosen: 'en' })).toBe('en');
	});
});

describe('moving a visitor to the English address', () => {
	test('someone who reads or chose English is moved from a Korean address', () => {
		expect(movedTo('/', readsEnglish)).toBe('/en');
		expect(movedTo('/mini', { ...readsKorean, chosen: 'en' })).toBe('/en/mini');
	});

	test('a Korean reader, a Korean choice and a crawler that names no language stay', () => {
		expect(movedTo('/', readsKorean)).toBeUndefined();
		expect(movedTo('/', { ...readsEnglish, chosen: 'ko' })).toBeUndefined();
		expect(movedTo('/')).toBeUndefined();
	});

	test('an English address and an address that is no public page move nobody', () => {
		expect(movedTo('/en', readsEnglish)).toBeUndefined();
		expect(movedTo('/samplecompany', readsEnglish)).toBeUndefined();
		expect(movedTo('/privacy', readsEnglish)).toBeUndefined();
	});
});
