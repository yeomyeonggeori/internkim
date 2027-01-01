import { getRequestEvent } from '$app/server';
import type { Cookies } from '@sveltejs/kit';
import { translatedPageAddress, translatedPageAt } from '$lib/company-path';
import { chosenLocaleKey, firstAcceptedLanguage, resolveLocale, type Locale } from '$lib/i18n/locale';

const defaultDocumentLanguage = '<html lang="ko">';

type ReadableCookies = Pick<Cookies, 'get'>;

function localeOfVisitor(request: Request, cookies: ReadableCookies): Locale {
	return resolveLocale(cookies.get(chosenLocaleKey), firstAcceptedLanguage(request.headers.get('accept-language')));
}

export function localeOfRequest(request: Request, cookies: ReadableCookies): Locale {
	return translatedPageAt(new URL(request.url).pathname)?.locale ?? localeOfVisitor(request, cookies);
}

export function englishAddressFor(request: Request, cookies: ReadableCookies): string | undefined {
	const asked = translatedPageAt(new URL(request.url).pathname);
	if (asked?.locale !== 'ko' || localeOfVisitor(request, cookies) !== 'en') return undefined;
	return translatedPageAddress(asked.page, 'en');
}

export function localeOfCurrentRequest(): Locale {
	return getRequestEvent().locals.locale;
}

export function withDocumentLanguage(html: string, locale: Locale): string {
	return html.replace(defaultDocumentLanguage, `<html lang="${locale}">`);
}
