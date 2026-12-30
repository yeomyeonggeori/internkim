<script lang="ts">
	import PageScroll from '$lib/components/page-scroll.svelte';
	import type { Snippet } from 'svelte';

	let { title, description = '', summary, children }: { title: string; description?: string; summary?: Snippet; children: Snippet } = $props();
</script>

<PageScroll element="main">
	<div class="mx-auto grid max-w-3xl gap-8 px-4 pt-7 pb-12 max-sm:pt-6 sm:px-8">
		<header class="grid gap-2">
			<h1 data-page-header class="text-2xl font-semibold">{title}</h1>
			{#if description}<p class="text-muted-foreground">{description}</p>{/if}
			{@render summary?.()}
		</header>
		{@render children()}
	</div>
</PageScroll>
