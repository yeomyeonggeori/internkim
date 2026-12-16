import { companyPathOf, companySlugOf, routePathOf } from '$lib/company-path';

const meetingRoutePattern = /^\/meeting\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function meetingPathOf(pathname: string, meetingID: string): string {
	return companyPathOf(companySlugOf(pathname), `/meeting/${meetingID}`);
}

function addressOf(link: string): URL | null {
	try {
		return new URL(link);
	} catch {
		return null;
	}
}

export function meetingIDOfLink(link: string, origin: string): string | null {
	const address = addressOf(link);
	if (!address || address.origin !== origin) return null;
	return meetingRoutePattern.exec(routePathOf(address.pathname))?.[1] ?? null;
}
