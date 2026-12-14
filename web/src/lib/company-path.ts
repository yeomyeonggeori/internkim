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
	'oauth',
	'organization',
	'room',
	'runs',
	'settings',
	'share',
	'start'
];

const reserved = new Set(reservedFirstSegments);
export const slugShape = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
export const privacyPolicyAlias = '/privacy';
export const privacyPolicyPath = '/share/privacy-policy';
export const termsOfServicePath = '/terms';
export const kimMiniPath = '/mini';
export const formerKimMiniPath = '/kimmini';

export function isUsableCompanyAddress(slug: string): boolean {
	return slugShape.test(slug) && !reserved.has(slug) && `/${slug}` !== privacyPolicyAlias;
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

const segmentsOutsideACompany = new Set(['api', 'auth', 'design', 'kimmini', 'manifest-apple.webmanifest', 'mini', 'oauth', 'share', 'start']);

function isKimMiniPath(pathname: string): boolean {
	return [kimMiniPath, formerKimMiniPath].some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function isOpenToAnyone(pathname: string): boolean {
	return pathname.startsWith('/share/') || isKimMiniPath(pathname) || routePathOf(pathname) === '/room';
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
