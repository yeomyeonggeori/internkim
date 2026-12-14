<script module lang="ts">
	export type SummaryFact = { label: string; value?: string };
</script>

<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';

	let { facts }: { facts: SummaryFact[] } = $props();
</script>

<dl class="grid grid-cols-2 overflow-hidden rounded-lg border bg-card sm:grid-cols-3 lg:grid-flow-col lg:grid-cols-none lg:auto-cols-fr">
	{#each facts as fact (fact.label)}
		<div class="-mr-px -mb-px flex min-w-0 flex-col gap-1 border-r border-b px-3 py-2.5 sm:px-4 sm:py-3">
			<dt class="text-xs text-muted-foreground">{fact.label}</dt>
			{#if fact.value === undefined}
				<dd aria-hidden="true" class="flex h-[1lh] items-center text-sm sm:text-base"><Skeleton class="h-4 w-12" /></dd>
			{:else}
				<dd class="break-words text-sm font-medium tabular-nums sm:truncate sm:text-base" title={fact.value}>{fact.value}</dd>
			{/if}
		</div>
	{/each}
</dl>
