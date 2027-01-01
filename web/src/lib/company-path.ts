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

type TranslatedPage = { page: string; locale: Locale; address: string };

const translatedPages: TranslatedPage[] = [
	{ page: '/', locale: 'ko', address: '/' },
	{ page: '/', locale: 'en', address: '/en' },
	{ page: kimMiniPath, locale: 'ko', address: kimMiniPath },
	{ page: kimMiniPath, locale: 'en', address: `/en${kimMiniPath}` }
];

export function translatedPageAt(pathname: string): TranslatedPage | undefined {
	const address = pathname === '/' ? pathname : pathname.replace(/\/$/, '');
	return translatedPages.find((translated) => translated.address === address);
}

export function translatedPageAddress(page: string, locale: Locale): string {
	return translatedPages.find((translated) => translated.page === page && translated.locale === locale)?.address ?? page;
}

export function isUsableCompanyAddress(slug: string): boolean {
	return slugShape.test(slug) && !reserved.has(slug);
}

export function companySlugOf(pathname: string): string {
	const [, first = ''] = pathname.split('/');
	return isUsableCompanyAddress(first) ? first : '';
}

export function routePathOf(pathname: string): string {
	const translatedPage = translatedPageAt(pathname);
	if (translatedPage?.locale === 'en') return translatedPage.page;
	const slug = companySlugOf(pathname);
	if (!slug) return pathname;
	const remainder = pathname.slice(`/${slug}`.length);
	return remainder === '' ? '/' : remainder;
}

const segmentsOutsideACompany = new Set(['api', 'auth', 'design', 'kimmini', 'manifest-apple.webmanifest', 'mini', 'oauth', 'privacy', 'share', 'start', 'terms']);

const pagesOpenToAnyone = [kimMiniPath, formerKimMiniPath, privacyPolicyPath, termsOfServicePath];

function isPageOrBelow(pathname: string, page: string): boolean {
	return pathname === page || pathname.startsWith(`${page}/`);
}

export function isOpenToAnyone(pathname: string): boolean {
	const asked = translatedPageAt(pathname)?.page ?? pathname;
	return pathname.startsWith('/share/') || pagesOpenToAnyone.some((page) => isPageOrBelow(asked, page)) || routePathOf(pathname) === '/room';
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
