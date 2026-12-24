<script lang="ts">
	import * as Card from '$lib/components/ui/card';
	import type { Snippet } from 'svelte';

	let {
		title,
		tags,
		description,
		actions,
		children,
		footer,
		isList = false,
		isDimmed = false
	}: {
		title: string;
		tags?: Snippet;
		description?: string;
		actions?: Snippet;
		children: Snippet;
		footer?: Snippet;
		isList?: boolean;
		isDimmed?: boolean;
	} = $props();

	const titleID = $props.id();
</script>

<section aria-labelledby={titleID} class="grid min-w-0 gap-3">
	<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2.5">
		<div class="grid min-w-0 flex-[1_1_170px] gap-0.5 break-keep">
			<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
				<h2 id={titleID} data-slot="settings-block-title" class="text-base leading-6 font-semibold">{title}</h2>
				{@render tags?.()}
			</div>
			{#if description}<p class="text-sm leading-5 text-pretty text-muted-foreground">{description}</p>{/if}
		</div>
		{#if actions}<div class="flex flex-none gap-2">{@render actions()}</div>{/if}
	</div>
	<Card.Root class="gap-0 py-0">
		<div role={isList ? 'list' : undefined} aria-labelledby={isList ? titleID : undefined} class={['divide-y', isDimmed && 'opacity-50']}>
			{@render children()}
		</div>
	</Card.Root>
	{#if footer}<div class="flex flex-wrap items-center justify-end gap-2">{@render footer()}</div>{/if}
</section>
