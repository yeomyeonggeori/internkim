<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ScrollArea } from '$lib/components/ui/scroll-area/index.js';

	let { children }: { children?: Snippet } = $props();
</script>

<ScrollArea type="auto" orientation="horizontal" class="channel-table">
	<table>{@render children?.()}</table>
</ScrollArea>

<style>
	:global(.channel-table) {
		--channel-table-rule: color-mix(in srgb, currentColor 14%, transparent);
		width: fit-content;
		max-width: 100%;
		margin: 0.5rem 0;
		border: 1px solid var(--channel-table-rule);
		border-radius: 0.5rem;
		overflow: hidden;
	}
	:global(.channel-table:has([data-slot='scroll-area-scrollbar'])) table {
		margin-bottom: 0.75rem;
	}
	:global(.channel-table [data-slot='scroll-area-scrollbar']) {
		padding: 1px 4px 3px;
	}
	:global(.channel-table [data-slot='scroll-area-thumb']) {
		background: color-mix(in srgb, currentColor 32%, transparent);
	}
	table {
		width: max-content;
		margin: 0;
		border-collapse: separate;
		border-spacing: 0;
		font-size: 0.9em;
	}
	table :global(:is(th, td)) {
		border: 0;
		border-top: 1px solid var(--channel-table-rule);
		padding: 0.375rem 0.75rem;
		text-align: left;
		vertical-align: top;
		white-space: nowrap;
	}
	table :global(tbody tr:last-child td) {
		border-bottom: 0;
	}
	table :global(thead th) {
		border-top: 0;
		background: color-mix(in srgb, currentColor 6%, transparent);
		font-weight: 600;
	}
</style>
