import { attendancePreviewEnabled } from '$lib/attendance/attendance-preview';
import { browser } from '$app/environment';
import { adminApiFetch } from '$lib/admin-api';
import { localeOfAddress, translatedPageOf } from '$lib/company-path';
import { isSupabaseConfigured } from '$lib/supabase';

import { chosenLocaleCookie, chosenLocaleInCookies, chosenLocaleKey, parseLocale, resolveLocale, type Locale } from './locale';

export type { Locale };

let localeValue = $state<Locale>(browser ? renderedLocale() : 'ko');
let addressLocale = $state<Locale>();
let requestLocale: (() => Locale) | undefined;

export const localeOptions: { value: Locale; label: string; shortLabel: string }[] = [
	{ value: 'ko', label: '한국어', shortLabel: 'KO' },
	{ value: 'en', label: 'English', shortLabel: 'EN' }
];

export const currentLocale = {
	get value() {
		return requestLocale ? requestLocale() : (addressLocale ?? localeValue);
	}
};

export function readLocaleFromRequest(reader: () => Locale) {
	requestLocale = reader;
}

export function followLocaleOfAddress(pathname: string) {
	addressLocale = localeOfAddress(pathname);
}

export function initializeLocale() {
	if (!browser) return;
	if (attendancePreviewEnabled()) { localeValue = 'ko'; return; }

	const storedLocale = parseLocale(localStorage.getItem(chosenLocaleKey));
	const cookieLocale = chosenLocaleInCookies(document.cookie);
	// A crawler that runs scripts reports an English browser without having asked
	// for English, so a public page keeps the language it was served in.
	const visitorLanguage = translatedPageOf(location.pathname) ? renderedLocale() : navigator.language;
	localeValue = resolveLocale(storedLocale ?? cookieLocale, visitorLanguage);
	if (storedLocale && storedLocale !== cookieLocale) rememberChosenLocale(storedLocale);
	void loadServerLocale();
}

export function setLocale(nextLocale: Locale) {
	localeValue = nextLocale;
	if (browser) rememberChosenLocale(nextLocale);
	if (browser) void saveServerLocale(nextLocale);
}

function renderedLocale(): Locale {
	if (attendancePreviewEnabled()) return 'ko';
	return parseLocale(document.documentElement.lang) ?? 'ko';
}

function rememberChosenLocale(locale: Locale) {
	localStorage.setItem(chosenLocaleKey, locale);
	document.cookie = chosenLocaleCookie(locale);
}

async function loadServerLocale() {
	if (isSupabaseConfigured()) return;
	try {
		const response = await adminApiFetch('/admin/api/locale');
		if (!response.ok) return;
		const payload = (await response.json()) as { locale?: string };
		const locale = parseLocale(payload.locale ?? null);
		if (!locale) return;
		localeValue = locale;
		rememberChosenLocale(locale);
	} catch {
		return;
	}
}

async function saveServerLocale(locale: Locale) {
	if (isSupabaseConfigured()) return;
	try {
		await adminApiFetch('/admin/api/locale', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ locale })
		});
	} catch {
		return;
	}
}
