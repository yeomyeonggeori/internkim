<script lang="ts">
	import * as Item from '$lib/components/ui/item/index.js';
	import MessengerInboxSkeletonRows from './messenger-inbox-skeleton-rows.svelte';

	let { label }: { label: string } = $props();
</script>

<div role="status" aria-busy="true" class="min-h-0 flex-1 overflow-hidden">
	<span class="sr-only">{label}</span>
	<Item.Group aria-hidden="true" class="gap-1 p-2">
		<MessengerInboxSkeletonRows count={3} />
	</Item.Group>
</div>
