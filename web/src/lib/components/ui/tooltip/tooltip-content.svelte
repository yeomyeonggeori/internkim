<script lang="ts">
	import { Tooltip as TooltipPrimitive } from "bits-ui";
	import { cn } from "$lib/utils.js";
	import TooltipPortal from "./tooltip-portal.svelte";
	import type { ComponentProps } from "svelte";
	import type { WithoutChildrenOrChild } from "$lib/utils.js";

	let {
		ref = $bindable(null),
		class: className,
		sideOffset = 6,
		side = "top",
		children,
		portalProps,
		...restProps
	}: TooltipPrimitive.ContentProps & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof TooltipPortal>>;
	} = $props();
</script>

<TooltipPortal {...portalProps}>
	<TooltipPrimitive.Content
		bind:ref
		data-slot="tooltip-content"
		{sideOffset}
		{side}
		class={cn(
			"inline-flex w-fit max-w-xs origin-(--bits-tooltip-content-transform-origin) items-center gap-1.5 rounded-lg border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md has-data-[slot=kbd]:pr-1 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-97 data-[state=delayed-open]:duration-150 data-closed:animate-out data-closed:fade-out-0 data-closed:duration-75 motion-reduce:zoom-in-100",
			className
		)}
		{...restProps}
	>
		{#snippet child({ props, wrapperProps })}
			<div
				{...wrapperProps}
				style={`${(wrapperProps as { style?: string }).style ?? ''};z-index:var(--layer-tooltip)`}
			>
				<div {...props}>
					{@render children?.()}
				</div>
			</div>
		{/snippet}
	</TooltipPrimitive.Content>
</TooltipPortal>
