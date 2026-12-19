<script lang="ts">
	import * as Item from '$lib/components/ui/item/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton';

	let { count }: { count: number } = $props();

	const widths = [
		{ name: 'w-20', reason: 'w-28', text: 'w-4/5' },
		{ name: 'w-16', reason: 'w-24', text: 'w-3/5' },
		{ name: 'w-24', reason: 'w-20', text: 'w-2/3' }
	];
	const rows = $derived(Array.from({ length: count }, (_, index) => widths[index % widths.length]));
</script>

{#each rows as row, index (index)}
	<Item.Root size="sm" data-inbox-skeleton-row>
		<Item.Media>
			<Skeleton class="size-8 rounded-full" />
		</Item.Media>
		<Item.Content class="min-w-0">
			<Item.Title class="h-[1lh] w-full">
				<Skeleton class="h-3.5 {row.name}" />
				<Skeleton class="ml-auto h-3 w-8" />
			</Item.Title>
			<div class="flex h-5 items-center"><Skeleton class="h-3.5 {row.reason}" /></div>
			<div class="flex h-[1lh] items-center leading-normal"><Skeleton class="h-3.5 {row.text}" /></div>
		</Item.Content>
	</Item.Root>
{/each}
