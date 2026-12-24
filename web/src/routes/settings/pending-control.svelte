<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	let {
		isPending,
		line = 'w-24',
		class: className,
		children
	}: { isPending: boolean; line?: string; class?: string; children: Snippet } = $props();
</script>

<div class={cn('relative', isPending && '[&_:is(input,textarea)]:text-transparent [&_:is(input,textarea)]:placeholder:text-transparent', className)}>
	{@render children()}
	{#if isPending}
		<Skeleton aria-hidden="true" class={cn('pointer-events-none absolute top-1/2 left-2.5 h-3.5 max-w-[calc(100%-1.25rem)] -translate-y-1/2 bg-input', line)} />
	{/if}
</div>
