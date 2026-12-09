<script lang="ts">
	import { Dialog as SheetPrimitive } from "bits-ui";
	import { provideSheetClose } from "./swipe-to-close.js";

	let { open = $bindable(false), ...restProps }: SheetPrimitive.RootProps = $props();

	provideSheetClose(() => (open = false));
</script>

<SheetPrimitive.Root bind:open {...restProps} />
