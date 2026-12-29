<script lang="ts">
	import { Dialog as SheetPrimitive } from "bits-ui";
	import { provideSheetClose } from "./swipe-to-close.js";

	let { open = $bindable(false), onOpenChange, ...restProps }: SheetPrimitive.RootProps = $props();

	provideSheetClose(() => {
		if (!open) return;
		open = false;
		onOpenChange?.(false);
	});
</script>

<SheetPrimitive.Root bind:open {onOpenChange} {...restProps} />
