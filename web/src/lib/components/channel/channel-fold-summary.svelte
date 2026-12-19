<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';

	let { children, attributes }: { children?: Snippet; attributes?: HTMLAttributes<HTMLElement> } = $props();
</script>

<summary
	{...attributes}
	class="focus-visible:ring-ring/50 flex w-fit cursor-pointer list-none items-center gap-0.5 rounded-sm text-xs opacity-70 outline-none select-none hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 [&::-webkit-details-marker]:hidden"
>
	{@render children?.()}
	<ChevronDownIcon
		class="size-3.5 transition-transform motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
		aria-hidden="true"
	/>
</summary>
