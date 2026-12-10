import { describe, expect, test } from 'bun:test';
import { chosenLocaleCookie, chosenLocaleInCookies, firstAcceptedLanguage, resolveLocale } from '../../../src/lib/i18n/locale';

function localeOfVisitor(cookieLocale: string | undefined, acceptLanguage: string | null) {
	return resolveLocale(cookieLocale, firstAcceptedLanguage(acceptLanguage));
}

describe('the language a page is first rendered in', () => {
	test('a chosen language wins over the browser language', () => {
		expect(localeOfVisitor('ko', 'en-US,en;q=0.9')).toBe('ko');
		expect(localeOfVisitor('en', 'ko-KR,ko;q=0.9')).toBe('en');
	});

	test('an English browser reads English', () => {
		expect(localeOfVisitor(undefined, 'en-US,en;q=0.9,ko;q=0.8')).toBe('en');
		expect(localeOfVisitor(undefined, 'en')).toBe('en');
	});

	test('a Korean, Japanese or silent browser reads Korean', () => {
		expect(localeOfVisitor(undefined, 'ko-KR,ko;q=0.9,en;q=0.8')).toBe('ko');
		expect(localeOfVisitor(undefined, 'ja-JP,en;q=0.5')).toBe('ko');
		expect(localeOfVisitor(undefined, null)).toBe('ko');
		expect(localeOfVisitor(undefined, '')).toBe('ko');
	});

	test('a cookie naming no known language is ignored', () => {
		expect(localeOfVisitor('fr', 'en-US')).toBe('en');
		expect(localeOfVisitor('', 'ko-KR')).toBe('ko');
	});
});

describe('the cookie that carries a chosen language', () => {
	test('it is read back from the document cookies it was written to', () => {
		const written = chosenLocaleCookie('en').split(';')[0] ?? '';
		expect(chosenLocaleInCookies(`theme=dark; ${written}`)).toBe('en');
		expect(chosenLocaleInCookies('theme=dark')).toBeUndefined();
		expect(chosenLocaleInCookies('internkim.locale=fr')).toBeUndefined();
	});

	test('it reaches every path for a year and is sent on top-level navigation', () => {
		expect(chosenLocaleCookie('ko')).toBe('internkim.locale=ko; Path=/; Max-Age=31536000; SameSite=Lax');
	});
});
