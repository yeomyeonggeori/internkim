<script lang="ts">
	import { page } from '$app/state';
	import { localeOfAddress, translatedPageAddress, translatedPageOf } from '$lib/company-path';
	import type { Locale } from '$lib/i18n/locale';
	import { siteOrigin } from './links';

	const translatedPage = $derived(translatedPageOf(page.url.pathname));

	function urlIn(translated: string, locale: Locale) {
		return siteOrigin + translatedPageAddress(translated, locale);
	}
</script>

<!-- Any company address shows this page to a signed-out visitor, taken or not,
     so those copies stay out of search without saying which are taken. -->
<svelte:head>
	{#if translatedPage}
		<link rel="canonical" href={urlIn(translatedPage, localeOfAddress(page.url.pathname) ?? 'ko')} />
		<link rel="alternate" hreflang="ko" href={urlIn(translatedPage, 'ko')} />
		<link rel="alternate" hreflang="en" href={urlIn(translatedPage, 'en')} />
		<link rel="alternate" hreflang="x-default" href={urlIn(translatedPage, 'ko')} />
	{:else}
		<meta name="robots" content="noindex" />
	{/if}
</svelte:head>
