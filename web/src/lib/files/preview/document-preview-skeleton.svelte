<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn } from '$lib/utils';

	let {
		variant = 'page',
		isMiniature = false,
		label,
		class: className = ''
	}: {
		variant?: 'page' | 'sheet';
		isMiniature?: boolean;
		label?: string;
		class?: string;
	} = $props();
</script>

<div
	role="status"
	aria-busy="true"
	aria-label={label}
	class={cn(
		isMiniature
			? 'flex h-full w-full flex-col gap-2 p-3'
			: variant === 'sheet'
				? 'flex h-full w-full flex-col gap-2 overflow-hidden p-4'
				: 'flex h-full w-full items-start justify-center overflow-hidden p-6',
		className
	)}
>
	{#if isMiniature}
		<Skeleton class="h-3 w-2/3" aria-hidden="true" />
		<Skeleton class="h-2.5 w-full" aria-hidden="true" />
		<Skeleton class="h-2.5 w-5/6" aria-hidden="true" />
		<Skeleton class="mt-1 w-full flex-1 rounded-md" aria-hidden="true" />
	{:else if variant === 'sheet'}
		<div class="grid grid-cols-4 gap-2 border-b pb-2.5" aria-hidden="true">
			{#each [0, 1, 2, 3] as column (column)}<Skeleton class="h-5 w-full rounded-sm" />{/each}
		</div>
		<div class="grid gap-2" aria-hidden="true">
			{#each [0, 1, 2, 3, 4, 5, 6] as row (row)}
				<div class="grid grid-cols-4 gap-2">
					{#each [0, 1, 2, 3] as column (column)}<Skeleton class="h-6 w-full rounded-sm" />{/each}
				</div>
			{/each}
		</div>
	{:else}
		<div class="flex w-full max-w-2xl flex-col gap-4 rounded-xl border bg-card/60 p-6 shadow-xs" aria-hidden="true">
			<Skeleton class="h-6 w-2/5" />
			<div class="grid gap-2.5">
				<Skeleton class="h-3.5 w-full" />
				<Skeleton class="h-3.5 w-11/12" />
				<Skeleton class="h-3.5 w-4/5" />
			</div>
			<Skeleton class="h-44 w-full rounded-lg" />
			<div class="grid gap-2.5">
				<Skeleton class="h-3.5 w-full" />
				<Skeleton class="h-3.5 w-3/4" />
			</div>
		</div>
	{/if}
</div>
