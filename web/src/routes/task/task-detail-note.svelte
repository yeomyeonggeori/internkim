<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createDelayedVisible } from '$lib/ux';
	import type { TaskMoment } from './task-date-range';
	import TaskDetailCard from './task-detail-card.svelte';

	type Props = {
		note: string | undefined;
		label: string;
		emptyLabel: string;
		createdOn: string;
		createdMoment: TaskMoment | undefined;
	};

	let { note, label, emptyLabel, createdOn, createdMoment }: Props = $props();
	const createdParts = $derived(createdOn.split('{date}'));
	const pendingNote = createDelayedVisible(() => note === undefined, { delayMs: 120, minVisibleMs: 180 });
</script>

{#snippet created()}
	{#if createdMoment}
		<span class="ml-auto text-xs text-muted-foreground">
			{createdParts[0]}<time
				datetime={createdMoment.iso}
				title={createdMoment.exact}
				class="underline decoration-muted-foreground/40 underline-offset-2 hover:text-foreground"
			>{createdMoment.day}</time>{createdParts[1] ?? ''}
		</span>
	{/if}
{/snippet}

<TaskDetailCard title={label} aside={created}>
	{#if note?.trim()}
		<p class="whitespace-pre-wrap break-words px-4 py-3 text-[15px] leading-7">{note}</p>
	{:else if note === undefined}
		<div role="status" aria-busy="true" aria-label={label} class="grid min-h-16 gap-2 px-4 py-4">
			{#if pendingNote.visible}
				<Skeleton class="h-4 w-5/6" aria-hidden="true" />
				<Skeleton class="h-4 w-2/3" aria-hidden="true" />
			{/if}
		</div>
	{:else}
		<p class="px-4 py-3 text-sm text-muted-foreground">{emptyLabel}</p>
	{/if}
</TaskDetailCard>
