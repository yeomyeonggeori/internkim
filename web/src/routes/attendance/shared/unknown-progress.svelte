<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn } from '$lib/utils';

	let { class: className = '', ...restProps }: { class?: string; 'data-testid'?: string } = $props();
</script>

<span class={cn('block h-1.5 overflow-hidden rounded-full', className)} aria-hidden="true" {...restProps}>
	<Skeleton class="h-full w-full rounded-full" />
</span>
