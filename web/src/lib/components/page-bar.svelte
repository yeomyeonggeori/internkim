<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<div data-page-bar class="shrink-0">
	{@render children()}
</div>
