<script lang="ts">
	import * as Item from '$lib/components/ui/item';
	import type { Snippet } from 'svelte';

	let { role, children }: { role?: 'status' | 'alert'; children: Snippet } = $props();
</script>

<Item.Description {role} class={['line-clamp-none text-[13px] leading-4.5 text-pretty wrap-anywhere', role === 'alert' && 'text-destructive']}>
	{@render children()}
</Item.Description>
