import { getRequestEvent } from '$app/server';
import type { Cookies } from '@sveltejs/kit';
import { localeOfAddress } from '$lib/company-path';
import { chosenLocaleKey, firstAcceptedLanguage, resolveLocale, type Locale } from '$lib/i18n/locale';

const defaultDocumentLanguage = '<html lang="ko">';

export function localeOfRequest(request: Request, cookies: Cookies): Locale {
	return localeOfAddress(new URL(request.url).pathname) ?? resolveLocale(cookies.get(chosenLocaleKey), firstAcceptedLanguage(request.headers.get('accept-language')));
}

export function localeOfCurrentRequest(): Locale {
	return getRequestEvent().locals.locale;
}

export function withDocumentLanguage(html: string, locale: Locale): string {
	return html.replace(defaultDocumentLanguage, `<html lang="${locale}">`);
}
