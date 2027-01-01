import { attendancePreviewEnabled } from '$lib/attendance/attendance-preview';
import { browser } from '$app/environment';
import { page } from '$app/state';
import { adminApiFetch } from '$lib/admin-api';
import { translatedPageAt } from '$lib/company-path';
import { isSupabaseConfigured } from '$lib/supabase';

import { chosenLocaleCookie, chosenLocaleInCookies, chosenLocaleKey, parseLocale, resolveLocale, type Locale } from './locale';

export type { Locale };

let localeValue = $state<Locale>(browser ? renderedLocale() : 'ko');
const shownLocale = $derived(translatedPageAt(page.url.pathname)?.locale ?? localeValue);
let requestLocale: (() => Locale) | undefined;

export const localeOptions: { value: Locale; label: string; shortLabel: string }[] = [
	{ value: 'ko', label: '한국어', shortLabel: 'KO' },
	{ value: 'en', label: 'English', shortLabel: 'EN' }
];

export const currentLocale = {
	get value() {
		return requestLocale ? requestLocale() : shownLocale;
	}
};

export function readLocaleFromRequest(reader: () => Locale) {
	requestLocale = reader;
}

export function storedLocale(): Locale | undefined {
	return parseLocale(localStorage.getItem(chosenLocaleKey));
}

export function initializeLocale() {
	if (!browser) return;
	if (attendancePreviewEnabled()) { localeValue = 'ko'; return; }

	const stored = storedLocale();
	const cookieLocale = chosenLocaleInCookies(document.cookie);
	localeValue = resolveLocale(stored ?? cookieLocale, navigator.language);
	if (stored && stored !== cookieLocale) rememberChosenLocale(stored);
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
