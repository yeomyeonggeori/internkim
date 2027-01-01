<script lang="ts">
	import { page } from '$app/state';
	import { translatedPageAddress, translatedPageAt } from '$lib/company-path';
	import type { Locale } from '$lib/i18n/locale';

	const shown = $derived(translatedPageAt(page.url.pathname));

	function urlOf(translatedPage: string, locale: Locale) {
		return new URL(translatedPageAddress(translatedPage, locale), page.url.origin).href;
	}
</script>

<svelte:head>
	{#if shown}
		<link rel="canonical" href={urlOf(shown.page, shown.locale)} />
		<link rel="alternate" hreflang="ko" href={urlOf(shown.page, 'ko')} />
		<link rel="alternate" hreflang="en" href={urlOf(shown.page, 'en')} />
		<link rel="alternate" hreflang="x-default" href={urlOf(shown.page, 'ko')} />
	{:else}
		<meta name="robots" content="noindex" />
	{/if}
</svelte:head>
