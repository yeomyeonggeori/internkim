<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	let { label, showSenderNames = false }: { label: string; showSenderNames?: boolean } = $props();

	const bubbleSizes = ['h-10.5 w-56', 'h-16.5 w-72', 'h-10.5 w-44'];
</script>

<div role="status" aria-busy="true" class="h-full min-h-0 flex-1 overflow-hidden" data-message-skeleton>
	<span class="sr-only">{label}</span>
	<div aria-hidden="true" class="flex h-full flex-col justify-end gap-4 px-4 pb-[calc(var(--dock-height,0px)+2.5rem)]">
		{#each bubbleSizes as bubbleSize (bubbleSize)}
			<div class="flex gap-2 py-1">
				<Skeleton class="size-8 shrink-0 rounded-full {showSenderNames ? '' : 'mt-[5px]'}" />
				<div class="flex min-w-0 flex-1 flex-col gap-0.5">
					{#if showSenderNames}
						<div class="flex h-4 items-center"><Skeleton class="h-3 w-12" /></div>
					{/if}
					<Skeleton class="max-w-[min(80%,32rem)] rounded-xl {bubbleSize}" />
				</div>
			</div>
		{/each}
	</div>
</div>
