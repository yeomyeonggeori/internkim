<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		label?: string;
		aside?: Snippet;
		children: Snippet;
	};

	let { title, label, aside, children }: Props = $props();
</script>

<section class="overflow-hidden rounded-lg border" aria-label={label}>
	<header class="flex h-11 items-center gap-2 border-b bg-muted/40 px-4">
		<h3 class="text-sm font-medium">{title}</h3>
		{@render aside?.()}
	</header>
	{@render children()}
</section>
