import { routePathOf } from '$lib/company-path';

export type MoreNavigationDirection = 'forward' | 'back';

const morePath = '/more';

function isWithin(routePath: string, sectionPath: string): boolean {
	const base = sectionPath.replace(/\/$/, '');
	return routePath === base || routePath.startsWith(`${base}/`);
}

export function isReachedFromMore(pathname: string, moreItemHrefs: string[]): boolean {
	const routePath = routePathOf(pathname);
	return moreItemHrefs.some((href) => isWithin(routePath, routePathOf(href)));
}

export function moreNavigationDirection(fromPathname: string, toPathname: string, moreItemHrefs: string[]): MoreNavigationDirection | undefined {
	const isFromMore = isWithin(routePathOf(fromPathname), morePath);
	const isToMore = isWithin(routePathOf(toPathname), morePath);
	if (isFromMore && isReachedFromMore(toPathname, moreItemHrefs)) return 'forward';
	if (isToMore && isReachedFromMore(fromPathname, moreItemHrefs)) return 'back';
	return undefined;
}
