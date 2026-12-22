<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	let { label }: { label: string } = $props();

	const answerLineWidths = ['w-[92%]', 'w-[84%]', 'w-[88%]', 'w-[46%]'];
</script>

<div role="status" aria-busy="true" class="h-full min-h-0 flex-1 overflow-hidden" data-session-skeleton>
	<span class="sr-only">{label}</span>
	<div aria-hidden="true" class="flex flex-col gap-4 px-4 pt-8 max-sm:pt-(--session-top-inset,4rem)">
		<div class="flex h-5 items-center justify-center"><Skeleton class="h-3 w-28" /></div>
		<Skeleton class="ml-auto h-9.5 w-52 rounded-xl" />
		<div class="flex flex-col py-1">
			{#each answerLineWidths as width (width)}
				<div class="flex h-6 items-center"><Skeleton class="h-3.5 {width}" /></div>
			{/each}
		</div>
	</div>
</div>
