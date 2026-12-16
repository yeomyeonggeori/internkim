export const reservedFirstSegments = [
	'admin',
	'api',
	'assistant',
	'attendance',
	'auth',
	'calendar',
	'meeting',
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

export function isUsableCompanyAddress(slug: string): boolean {
	return slugShape.test(slug) && !reserved.has(slug);
}

export function companySlugOf(pathname: string): string {
	const [, first = ''] = pathname.split('/');
	return isUsableCompanyAddress(first) ? first : '';
}

export function routePathOf(pathname: string): string {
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
