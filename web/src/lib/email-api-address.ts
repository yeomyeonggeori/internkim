const emailsPath = '/emails';
const apiHostPrefix = 'api.';

export function emailRoutePathOf(hostname: string, pathname: string): string | null {
	if (!hostname.toLowerCase().startsWith(apiHostPrefix)) return null;
	if (pathname !== emailsPath && !pathname.startsWith(`${emailsPath}/`)) return null;
	return `/api/v1${pathname}`;
}
