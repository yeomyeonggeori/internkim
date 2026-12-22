<script lang="ts">
	import { cn } from '$lib/utils.js';
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		class: className,
		children,
		...surfaceProps
	}: HTMLAttributes<HTMLDivElement> & { children?: Snippet } = $props();
</script>

<div data-slot="mobile-sheet-overlay" class="animate-in fade-in-0 fixed inset-0 z-(--layer-panel-popout) bg-black/40 duration-200" aria-hidden="true"></div>
<div
	{...surfaceProps}
	data-menu-sheet
	onpointermovecapture={(event) => event.preventDefault()}
	class={cn(
		'animate-in slide-in-from-bottom bg-popover text-popover-foreground fixed inset-x-0 bottom-0 z-(--layer-panel-popout) flex max-h-[80dvh] flex-col overflow-y-auto rounded-t-xl border-t px-0 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] duration-200 ease-(--ease-out-strong) outline-none',
		className,
		'w-auto min-w-0 overflow-y-auto rounded-t-xl pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]'
	)}
>
	<div class="bg-muted mx-auto mt-1 mb-2 h-1 w-[100px] shrink-0 rounded-full" aria-hidden="true"></div>
	{@render children?.()}
</div>
