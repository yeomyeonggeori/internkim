<script lang="ts">
	import { cn } from '$lib/utils';
	import { splitForMiddleTruncation } from './file-name-parts';

	let { name, class: className }: { name: string; class?: string } = $props();

	const parts = $derived(splitForMiddleTruncation(name));
</script>

<span class={cn('flex min-w-0', className)} title={name}
	>{#if parts.tail}<span class="sr-only select-none">{name}</span><span class="truncate" aria-hidden="true">{parts.head}</span><span class="shrink-0 whitespace-pre" aria-hidden="true">{parts.tail}</span
		>{:else}<span class="truncate">{name}</span>{/if}</span
>
