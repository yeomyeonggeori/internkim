<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		element = 'div',
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLElement>> & { element?: 'div' | 'main' } = $props();
</script>

<svelte:element
	this={element}
	bind:this={ref}
	data-page-scroll
	class={cn('min-h-0 min-w-0 flex-1 overflow-y-auto', className)}
	{...restProps}
>
	{@render children?.()}
</svelte:element>
