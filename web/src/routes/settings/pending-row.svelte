<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn } from '$lib/utils';

	let { label, class: className }: { label: string; class?: string } = $props();
</script>

<div role="status" aria-busy="true" aria-label={label} class={cn('grid gap-0.5 border border-transparent px-4 py-3', className)}>
	<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-32" /></div>
	<div aria-hidden="true" class="flex h-4 items-center"><Skeleton class="h-3 w-48 max-w-full" /></div>
</div>
