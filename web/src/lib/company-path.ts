import type { Locale } from '$lib/i18n/locale';

export const reservedFirstSegments = [
	'admin',
	'api',
	'assistant',
	'attendance',
	'auth',
	'calendar',
	'crm',
	'data-room',
	'design',
	'files',
	'flow',
	'handoff',
	'kimmini',
	'task',
	'mail',
	'manifest-apple.webmanifest',
	'memory',
	'messenger',
	'mini',
	'more',
	'oauth',
	'organization',
	'privacy',
	'room',
	'runs',
	'settings',
	'share',
	'start',
	'terms'
];

const reserved = new Set(reservedFirstSegments);
export const slugShape = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
export const privacyPolicyPath = '/privacy';
export const termsOfServicePath = '/terms';
export const kimMiniPath = '/mini';
export const formerKimMiniPath = '/kimmini';

// A crawler sends no Accept-Language, so English text it can only reach by
// that header is English text it never reads. These pages answer at an English
// address of their own as well. `en` is too short to be a company address.
const englishPrefix = '/en';
export const translatedPages = ['/', kimMiniPath];

export function translatedPageAddress(page: string, locale: Locale): string {
	if (locale !== 'en') return page;
	return page === '/' ? englishPrefix : `${englishPrefix}${page}`;
}

function withoutTrailingSlash(pathname: string): string {
	return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

function englishPageAt(pathname: string): string | undefined {
	const address = withoutTrailingSlash(pathname);
	return translatedPages.find((page) => address === translatedPageAddress(page, 'en'));
}

export function translatedPageOf(pathname: string): string | undefined {
	const address = withoutTrailingSlash(pathname);
	return translatedPages.find((page) => address === page) ?? englishPageAt(pathname);
}

export function localeOfAddress(pathname: string): Locale | undefined {
	return englishPageAt(pathname) ? 'en' : undefined;
}

export function isUsableCompanyAddress(slug: string): boolean {
	return slugShape.test(slug) && !reserved.has(slug);
}

export function companySlugOf(pathname: string): string {
	const [, first = ''] = pathname.split('/');
	return isUsableCompanyAddress(first) ? first : '';
}

export function routePathOf(pathname: string): string {
	const englishPage = englishPageAt(pathname);
	if (englishPage) return englishPage;
	const slug = companySlugOf(pathname);
	if (!slug) return pathname;
	const remainder = pathname.slice(`/${slug}`.length);
	return remainder === '' ? '/' : remainder;
}

const segmentsOutsideACompany = new Set(['api', 'auth', 'design', 'kimmini', 'manifest-apple.webmanifest', 'mini', 'oauth', 'privacy', 'share', 'start', 'terms']);

const pagesOpenToAnyone = [kimMiniPath, translatedPageAddress(kimMiniPath, 'en'), formerKimMiniPath, privacyPolicyPath, termsOfServicePath];

function isPageOrBelow(pathname: string, page: string): boolean {
	return pathname === page || pathname.startsWith(`${page}/`);
}

export function isOpenToAnyone(pathname: string): boolean {
	return pathname.startsWith('/share/') || pagesOpenToAnyone.some((page) => isPageOrBelow(pathname, page)) || routePathOf(pathname) === '/room';
}

export function wantsCompanyPrefix(pathname: string): boolean {
	if (companySlugOf(pathname) !== '') return false;
	const [, first = ''] = pathname.split('/');
	if (!reserved.has(first)) return false;
	return !segmentsOutsideACompany.has(first);
}

export function companyPathOf(slug: string, path: string): string {
	if (!slug) return path;
	const withinCompany = path.startsWith('/') ? path : `/${path}`;
	return withinCompany === '/' ? `/${slug}` : `/${slug}${withinCompany}`;
}
