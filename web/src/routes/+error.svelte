<script lang="ts">
	import { page } from '$app/state';
	import PageFailureNotice from '$lib/components/page-failure-notice.svelte';
	import PageNotFoundNotice from '$lib/components/page-not-found-notice.svelte';

	const detail = $derived(`${page.status}${page.error?.message ? ` · ${page.error.message}` : ''}`);
</script>

{#if page.status === 404}
	<PageNotFoundNotice />
{:else}
	<PageFailureNotice {detail} />
{/if}
