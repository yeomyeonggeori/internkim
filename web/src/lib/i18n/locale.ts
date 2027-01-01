export const locales = ['ko', 'en'] as const;

export type Locale = (typeof locales)[number];

export const chosenLocaleKey = 'internkim.locale';

const chosenLocaleCookieMaxAgeSeconds = 60 * 60 * 24 * 365;

export function localeOf(tag: string | null | undefined): Locale {
	return (tag ?? '').trim().toLowerCase().startsWith('en') ? 'en' : 'ko';
}

export function parseLocale(value: string | null | undefined): Locale | undefined {
	if (value === 'ko' || value === 'en') return value;
	return undefined;
}

export function resolveLocale(chosen: string | null | undefined, browserLanguage: string | null | undefined): Locale {
	return parseLocale(chosen) ?? localeOf(browserLanguage);
}

export function firstAcceptedLanguage(acceptLanguage: string | null): string {
	const [firstEntry = ''] = (acceptLanguage ?? '').split(',');
	const [tag = ''] = firstEntry.split(';');
	return tag.trim();
}

export function chosenLocaleInCookies(cookieText: string): Locale | undefined {
	for (const pair of cookieText.split(';')) {
		const [name = '', value = ''] = pair.split('=');
		if (name.trim() === chosenLocaleKey) return parseLocale(value.trim());
	}
	return undefined;
}

export function chosenLocaleCookie(locale: Locale): string {
	return `${chosenLocaleKey}=${locale}; Path=/; Max-Age=${chosenLocaleCookieMaxAgeSeconds}; SameSite=Lax`;
}
