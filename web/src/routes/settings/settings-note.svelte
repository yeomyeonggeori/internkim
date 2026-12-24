<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<p class="px-4 py-3 text-[13px] leading-4.5 break-keep text-pretty text-muted-foreground">{@render children()}</p>
