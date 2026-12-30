<script lang="ts">
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import { cn } from '$lib/utils';
	import type { ComponentProps, Snippet } from 'svelte';

	type SheetContentProps = ComponentProps<typeof Sheet.Content>;

	let {
		ref = $bindable(null),
		title,
		description,
		class: className,
		children,
		...restProps
	}: Omit<SheetContentProps, 'side' | 'showCloseButton' | 'closeLabel' | 'children'> & {
		title: string;
		description?: string;
		children: Snippet;
	} = $props();
</script>

<Sheet.Content bind:ref side="left" showCloseButton={false} data-scrolls-under-status-bar class={cn('bg-sidebar gap-0 p-0 pt-[var(--app-safe-top)]', className)} {...restProps}>
	<div aria-hidden="true" class="internkim-status-bar-fade absolute inset-x-0 top-0 z-10 [--status-bar-fade-color:var(--sidebar)] sm:hidden"></div>
	<Sheet.Header class="sr-only">
		<Sheet.Title>{title}</Sheet.Title>
		{#if description}<Sheet.Description>{description}</Sheet.Description>{/if}
	</Sheet.Header>
	{@render children()}
</Sheet.Content>
