<script lang="ts">
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { learningSoulText } from './learning-soul-text';
	import type { SoulChange } from './soul-document';
	import { changedFieldName, changedValueOf } from './soul-words';

	let { changes }: { changes: SoulChange[] } = $props();

	const text = createPageText(learningSoulText);
</script>

{#if changes.length}
	<div class="grid gap-0.5 rounded-md bg-muted/50 px-3 py-2.5 text-sm break-keep wrap-anywhere">
		{#each changes as change, index (index)}
			{#if index === 0 || changes[index - 1].field !== change.field}
				<span class="mt-1.5 text-xs text-muted-foreground first:mt-0">{changedFieldName(change)}</span>
			{/if}
			{#if change.removed !== undefined}<span class="text-destructive line-through">− {changedValueOf(change, change.removed)}</span>{/if}
			{#if change.added !== undefined}<span class="text-success">+ {changedValueOf(change, change.added)}</span>{/if}
		{/each}
	</div>
{:else}
	<p class="text-[13px] leading-4.5 text-muted-foreground">{text.noChange}</p>
{/if}
