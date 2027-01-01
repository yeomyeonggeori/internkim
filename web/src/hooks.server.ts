import { building } from '$app/environment';
import { env } from '$env/dynamic/private';
import { redirect, type Handle } from '@sveltejs/kit';
import { homePath } from '$lib/home-path';
import { movesToTheOneAddress } from '$lib/server/company-host-redirect';
import { apiReferenceHomeFor } from '$lib/server/api-reference-redirect';
import { defaultZone } from '$lib/server/fleet-domain';
import { asksForConsent, unframeableHeaders } from '$lib/server/consent-framing';
import { withInitialModeScript } from '$lib/server/initial-mode-script';
import { withStartFailureRecoveryScript } from '$lib/server/start-failure-recovery-script';
import { englishAddressFor, localeOfCurrentRequest, localeOfRequest, withDocumentLanguage } from '$lib/server/request-locale';
import { readLocaleFromRequest } from '$lib/i18n/locale.svelte';

readLocaleFromRequest(localeOfCurrentRequest);

export function preconnectTagsFor(rawURLs: string[]): string {
	const origins = new Set<string>();
	for (const rawURL of rawURLs) {
		const trimmed = rawURL.trim();
		if (!trimmed) continue;
		try {
			const parsed = new URL(trimmed);
			if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
				origins.add(parsed.origin);
			} else if (parsed.protocol === 'ws:') {
				origins.add(`http://${parsed.host}`);
			} else if (parsed.protocol === 'wss:') {
				origins.add(`https://${parsed.host}`);
			}
		} catch {
			// Ignore malformed or relative URLs.
		}
	}
	return [...origins].map((origin) => `<link rel="preconnect" href="${origin}" crossorigin />`).join('');
}

export const handle: Handle = async ({ event, resolve }) => {
	const startedAt = Date.now();
	event.locals.locale = localeOfRequest(event.request, event.cookies);

	if (event.request.method === 'OPTIONS') {
		return new Response(null, {
			headers: {
				'Access-Control-Allow-Origin': '*',
				'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
				'Access-Control-Allow-Headers': 'Content-Type'
			}
		});
	}

	const centralPlane = {
		projectURL: env.SUPABASE_URL ?? '',
		publishableKey: env.SUPABASE_PUBLISHABLE_KEY ?? '',
		vapidPublicKey: env.VAPID_PUBLIC_KEY ?? '',
		gatewayURL: env.GATEWAY_URL ?? ''
	};

	const zone = env.CLOUDFLARE_DOMAIN || defaultZone;

	const referenceHome = apiReferenceHomeFor(event.url.pathname, zone);
	if (referenceHome) redirect(308, referenceHome);

	if (!building && movesToTheOneAddress({ hostname: event.url.hostname, zone, pathname: event.url.pathname })) {
		redirect(308, `https://${zone}${event.url.pathname}${event.url.search}`);
	}

	const englishAddress = englishAddressFor(event.request, event.cookies);
	if (englishAddress) redirect(307, englishAddress + event.url.search);

	const preconnectTags = preconnectTagsFor([centralPlane.projectURL, centralPlane.gatewayURL]);

	const response = await resolve(event, {
		transformPageChunk: ({ html }) =>
			withDocumentLanguage(
				withStartFailureRecoveryScript(
					withInitialModeScript(
						html.replace(
							'<script id="central-plane" type="application/json">{}</script>',
							`${preconnectTags}<script id="central-plane" type="application/json">${JSON.stringify(centralPlane)}</script>`
						)
					)
				),
				event.locals.locale
			)
	});

	if (event.url.pathname.startsWith('/api/')) {
		response.headers.set('Access-Control-Allow-Origin', '*');
		response.headers.append('Server-Timing', `app;dur=${Date.now() - startedAt}`);
	}

	if (asksForConsent(event.url.pathname)) {
		for (const [name, value] of Object.entries(unframeableHeaders)) response.headers.set(name, value);
	}

	return response;
};
