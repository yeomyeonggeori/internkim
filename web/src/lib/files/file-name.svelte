<script lang="ts">
	import { cn } from '$lib/utils';
	import { splitForMiddleTruncation } from './file-name-parts';

	let { name, class: className }: { name: string; class?: string } = $props();

	const parts = $derived(splitForMiddleTruncation(name));
</script>

<span class={cn('flex min-w-0', className)} title={name}
	><span class="truncate">{parts.head}</span><span class="shrink-0 whitespace-pre">{parts.tail}</span></span
>
