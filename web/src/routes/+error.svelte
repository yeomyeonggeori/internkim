<script lang="ts">
	import { page } from '$app/state';
	import PageFailureNotice from '$lib/components/page-failure-notice.svelte';
	import PageNotFoundNotice from '$lib/components/page-not-found-notice.svelte';

	$effect(() => {
		if (page.status !== 404) console.warn('the page failed to load', page.status, page.error);
	});
</script>

{#if page.status === 404}
	<PageNotFoundNotice />
{:else}
	<PageFailureNotice />
{/if}
