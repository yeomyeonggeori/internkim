<script lang="ts" module>
	import { type VariantProps, tv } from "tailwind-variants";

	const stripe = "rounded-md border-0 border-l-3 px-3 text-foreground break-keep wrap-break-word *:data-[slot=alert-title]:font-semibold *:data-[slot=alert-description]:text-foreground";

	export const alertVariants = tv({
		base: "grid gap-0.5 rounded-lg border px-2.5 py-2 text-left text-sm has-data-[slot=alert-action]:relative has-data-[slot=alert-action]:pr-18 has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-2 *:[svg]:row-span-2 *:[svg]:translate-y-0.5 *:[svg]:text-current *:[svg:not([class*='size-'])]:size-4 group/alert relative w-full",
		variants: {
			variant: {
				default: "bg-card text-card-foreground",
				destructive: "bg-card text-destructive *:data-[slot=alert-description]:text-destructive/90 *:[svg]:text-current",
				note: `${stripe} border-l-muted-foreground/40 bg-muted/50 *:[svg]:text-muted-foreground`,
				warning: `${stripe} border-l-warning bg-warning-subtle/40 *:data-[slot=alert-title]:text-warning-subtle-foreground *:[svg]:text-warning-subtle-foreground`,
				caution: `${stripe} border-l-destructive bg-destructive/5 dark:bg-destructive/10 *:data-[slot=alert-title]:text-destructive *:[svg]:text-destructive`,
			},
		},
		defaultVariants: {
			variant: "default",
		},
	});

	export type AlertVariant = VariantProps<typeof alertVariants>["variant"];
</script>

<script lang="ts">
	import { cn, type WithElementRef } from "$lib/utils.js";
	import type { HTMLAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		variant = "default",
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
		variant?: AlertVariant;
	} = $props();
</script>

<div
	bind:this={ref}
	data-slot="alert"
	role="alert"
	class={cn(alertVariants({ variant }), className)}
	{...restProps}
>
	{@render children?.()}
</div>
