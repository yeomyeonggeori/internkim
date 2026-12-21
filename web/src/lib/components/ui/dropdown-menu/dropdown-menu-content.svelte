<script lang="ts">
	import { cn, type WithoutChildrenOrChild } from '$lib/utils.js';
	import DropdownMenuPortal from './dropdown-menu-portal.svelte';
	import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import MobileSheetSurface from '$lib/components/ui/mobile-sheet/mobile-sheet-surface.svelte';
	import type { ComponentProps } from 'svelte';

	let {
		ref = $bindable(null),
		sideOffset = 4,
		align = 'start',
		portalProps,
		class: className,
		children,
		...restProps
	}: DropdownMenuPrimitive.ContentProps & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof DropdownMenuPortal>>;
	} = $props();

	const isMobile = new IsMobile();
</script>

<DropdownMenuPortal {...portalProps}>
	{#if isMobile.current}
		<DropdownMenuPrimitive.ContentStatic bind:ref data-slot="dropdown-menu-content" {...restProps}>
			{#snippet child({ props })}
				<MobileSheetSurface {...props} class={className}>
					{@render children?.()}
				</MobileSheetSurface>
			{/snippet}
		</DropdownMenuPrimitive.ContentStatic>
	{:else}
		<DropdownMenuPrimitive.Content
			bind:ref
			data-slot="dropdown-menu-content"
			{sideOffset}
			{align}
			class={cn(
				'data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 ring-foreground/10 bg-popover text-popover-foreground data-[side=inline-start]:slide-in-from-right-2 data-[side=inline-end]:slide-in-from-left-2 z-(--layer-panel-popout) w-(--bits-dropdown-menu-anchor-width) min-w-32 overflow-x-hidden overflow-y-auto rounded-md p-1 shadow-md ring-1 duration-100 outline-none data-closed:overflow-hidden',
				className
			)}
			{children}
			{...restProps}
		/>
	{/if}
</DropdownMenuPortal>
