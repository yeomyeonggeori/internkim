import { companyPathOf, companySlugOf, routePathOf } from '$lib/company-path';

const callRoutePattern = /^\/call\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function callPathOf(pathname: string, callID: string): string {
	return companyPathOf(companySlugOf(pathname), `/call/${callID}`);
}

function addressOf(link: string): URL | null {
	try {
		return new URL(link);
	} catch {
		return null;
	}
}

export function callIDOfLink(link: string, origin: string): string | null {
	const address = addressOf(link);
	if (!address || address.origin !== origin) return null;
	return callRoutePattern.exec(routePathOf(address.pathname))?.[1] ?? null;
}
