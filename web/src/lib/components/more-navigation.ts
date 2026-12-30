import { routePathOf } from '$lib/company-path';

export type MoreNavigationDirection = 'forward' | 'back';

const morePath = '/more';

function sectionPathOf(pathname: string): string {
	return routePathOf(pathname).replace(/\/$/, '');
}

function isWithin(routePath: string, sectionPath: string): boolean {
	return routePath === sectionPath || routePath.startsWith(`${sectionPath}/`);
}

export function moreItemAbove(pathname: string, moreItemHrefs: string[]): string | undefined {
	const routePath = sectionPathOf(pathname);
	if (moreItemHrefs.some((href) => sectionPathOf(href) === routePath)) return undefined;
	return moreItemHrefs.find((href) => isWithin(routePath, sectionPathOf(href)));
}

export function isReachedFromMore(pathname: string, moreItemHrefs: string[]): boolean {
	const routePath = sectionPathOf(pathname);
	return moreItemHrefs.some((href) => isWithin(routePath, sectionPathOf(href)));
}

function pathAbove(pathname: string, moreItemHrefs: string[]): string | undefined {
	if (!isReachedFromMore(pathname, moreItemHrefs)) return undefined;
	const item = moreItemAbove(pathname, moreItemHrefs);
	return item === undefined ? morePath : sectionPathOf(item);
}

export function moreNavigationDirection(fromPathname: string, toPathname: string, moreItemHrefs: string[]): MoreNavigationDirection | undefined {
	if (pathAbove(toPathname, moreItemHrefs) === sectionPathOf(fromPathname)) return 'forward';
	if (pathAbove(fromPathname, moreItemHrefs) === sectionPathOf(toPathname)) return 'back';
	if (sectionPathOf(toPathname) === morePath && isReachedFromMore(fromPathname, moreItemHrefs)) return 'back';
	return undefined;
}

export function moreSectionOf(pathname: string, moreItemHrefs: string[]): string | undefined {
	const routePath = sectionPathOf(pathname);
	const matched = moreItemHrefs.find((href) => isWithin(routePath, sectionPathOf(href)));
	return matched === undefined ? undefined : sectionPathOf(matched);
}

export type MoreBackTarget =
	| { kind: 'in-page' }
	| { kind: 'previous-page'; href: string }
	| { kind: 'more'; href: string };

export type MoreBackContext = {
	hasInPageBack: boolean;
	pathname: string;
	moreHref: string;
	moreItemHrefs: string[];
};

export function moreBackTargetOf({ hasInPageBack, pathname, moreHref, moreItemHrefs }: MoreBackContext): MoreBackTarget | undefined {
	if (!isReachedFromMore(pathname, moreItemHrefs)) return undefined;
	if (hasInPageBack) return { kind: 'in-page' };
	const itemAbove = moreItemAbove(pathname, moreItemHrefs);
	return itemAbove === undefined ? { kind: 'more', href: moreHref } : { kind: 'previous-page', href: itemAbove };
}
