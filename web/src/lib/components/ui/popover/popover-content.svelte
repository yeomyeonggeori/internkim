<script lang="ts">
	import { Popover as PopoverPrimitive } from "bits-ui";
	import PopoverPortal from "./popover-portal.svelte";
	import MobileSheetSurface from "$lib/components/ui/mobile-sheet/mobile-sheet-surface.svelte";
	import { IsMobile } from "$lib/hooks/is-mobile.svelte";
	import { cn, type WithoutChildrenOrChild } from "$lib/utils.js";
	import type { ComponentProps } from "svelte";

	let {
		ref = $bindable(null),
		class: className,
		sideOffset = 4,
		align = "center",
		portalProps,
		children,
		...restProps
	}: PopoverPrimitive.ContentProps & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof PopoverPortal>>;
	} = $props();

	const isMobile = new IsMobile();
	const opensAsSheet = $derived(isMobile.current && restProps.customAnchor === undefined);
</script>

<PopoverPortal {...portalProps}>
	{#if opensAsSheet}
		<PopoverPrimitive.ContentStatic bind:ref data-slot="popover-content" {...restProps}>
			{#snippet child({ props })}
				<MobileSheetSurface {...props} class={cn(className, "gap-2.5 px-4 text-sm")}>
					{@render children?.()}
				</MobileSheetSurface>
			{/snippet}
		</PopoverPrimitive.ContentStatic>
	{:else}
		<PopoverPrimitive.Content
			bind:ref
			data-slot="popover-content"
			{sideOffset}
			{align}
			class={cn(
				"bg-popover text-popover-foreground data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 ring-foreground/10 flex flex-col gap-2.5 rounded-lg p-2.5 text-sm shadow-md ring-1 duration-100 data-[side=inline-start]:slide-in-from-right-2 data-[side=inline-end]:slide-in-from-left-2 z-(--layer-panel-popout) w-72 origin-(--transform-origin) outline-hidden",
				className
			)}
			{children}
			{...restProps}
		/>
	{/if}
</PopoverPortal>
