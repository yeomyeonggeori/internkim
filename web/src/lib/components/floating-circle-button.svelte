<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	let {
		label,
		href,
		onclick,
		class: className,
		style,
		ref = $bindable(null),
		children
	}: {
		label: string;
		href?: string;
		onclick?: (event: MouseEvent) => void;
		class?: string;
		style?: string;
		ref?: HTMLElement | null;
		children: Snippet;
	} = $props();

	const surfaceClass =
		'frosted-surface text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute z-20 flex size-9 items-center justify-center rounded-full border outline-none focus-visible:ring-2 active:scale-95 transition-[color,scale] duration-100 ease-(--ease-out-strong) [&_svg]:size-4 sm:hidden';
</script>

{#if href}
	<a bind:this={ref} {href} aria-label={label} {style} {onclick} class={cn(surfaceClass, className)}>{@render children()}</a>
{:else}
	<button bind:this={ref} type="button" aria-label={label} {style} {onclick} class={cn(surfaceClass, className)}>{@render children()}</button>
{/if}
