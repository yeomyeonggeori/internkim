import type { Reroute } from '@sveltejs/kit';
import { routePathOf } from '$lib/company-path';
import { emailRoutePathOf } from '$lib/email-api-address';

export const reroute: Reroute = ({ url }) => {
	if (url.pathname === '/v1' || url.pathname.startsWith('/v1/')) return `/api${url.pathname}`;
	return emailRoutePathOf(url.hostname, url.pathname) ?? routePathOf(url.pathname);
};
