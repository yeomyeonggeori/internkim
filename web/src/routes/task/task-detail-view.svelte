<script lang="ts">
	import type { Snippet } from 'svelte';
	import { taskStatusIcon } from './task-status-style';
	import { statusIconClass } from './task-style';
	import { Badge } from '$lib/components/ui/badge';
	import DefinitionBadge from '$lib/components/definition-badge.svelte';
	import PersonChip from '$lib/components/person-chip.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { taskDefinitionBadgeStyle } from './task-definition-colors';
	import { hasTaskRequestProvenance } from './task-options';
	import { taskLongDateText } from './task-date-range';
	import { formatTaskWeekCodeRange } from './task-week-label';
	import { sizeBadgeClass } from './task-style';
	import { taskDefinitionLabel } from './task-workspace-model';
	import type { TaskEditorText } from './task-editor-types';
	import type { Task } from './task-types';

	type Props = {
		task: Task;
		text: TaskEditorText;
		businessColor: (business: string | null) => string;
		taskTypeColor: (type: string | null) => string;
		memberEmail: (memberID: string) => string;
		canEditTask: boolean;
		parentTask: Task | undefined;
		onOpenTask: (task: Task) => void;
		body: Snippet;
	};

	let { task, text, businessColor, taskTypeColor, memberEmail, canEditTask, parentTask, onOpenTask, body }: Props = $props();

	const startDate = $derived(taskLongDateText(task.startDate, text.dateLocale));
	const endDate = $derived(taskLongDateText(task.endDate, text.dateLocale));
	const weekRange = $derived(task.weekCode ? formatTaskWeekCodeRange(task.weekCode) : '');
	const requesterName = $derived(
		task.requesterName || memberEmail(task.requesterID || '') || task.requesterID || text.requesterUnavailable
	);
</script>

{#snippet field(label: string, value: Snippet)}
	<div class="contents">
		<dt class="leading-6 text-muted-foreground">{label}</dt>
		<dd class="flex min-h-6 min-w-0 flex-wrap items-center gap-1">{@render value()}</dd>
	</div>
{/snippet}

{#snippet participants()}
	{#each task.participantIDs as participantID, index (participantID)}
		<PersonChip
			name={displayPersonName(task.participantNames[index] ?? participantID)}
			email={memberEmail(participantID)}
			seed={participantID}
		/>
	{/each}
{/snippet}

{#snippet requester()}
	<PersonChip
		name={requesterName}
		email={memberEmail(task.requesterID || '')}
		seed={task.requesterID || task.requesterName || text.requesterUnavailable}
	/>
{/snippet}

{#snippet week()}
	<span class="tabular-nums">{weekRange}</span>
{/snippet}

{#snippet start()}
	<span class={startDate ? 'tabular-nums' : 'text-muted-foreground'}>{startDate || text.noDate}</span>
{/snippet}

{#snippet end()}
	<span class={endDate ? 'tabular-nums' : 'text-muted-foreground'}>{endDate || text.noDate}</span>
{/snippet}

{#snippet size()}
	<Badge class={sizeBadgeClass(task.size)}>{task.size}</Badge>
{/snippet}

{#snippet business()}
	<Badge class="border-transparent" style={taskDefinitionBadgeStyle(businessColor(task.business))}>
		{task.business}
	</Badge>
{/snippet}

{#snippet parent()}
	{#if parentTask}
		{@const ParentStatusIcon = taskStatusIcon(parentTask.status)}
		<button
			type="button"
			class="-mx-1 flex min-w-0 items-start gap-1.5 rounded px-1 py-0.5 text-left hover:bg-muted/50"
			data-task-relationship-task={parentTask.id}
			onclick={() => parentTask && onOpenTask(parentTask)}
		>
			<span class={`mt-0.5 inline-flex shrink-0 ${statusIconClass(parentTask.status)}`}>
				<ParentStatusIcon class="size-4" />
			</span>
			<span class="min-w-0 break-words leading-5">{parentTask.content}</span>
		</button>
	{/if}
{/snippet}

{#snippet type()}
	<DefinitionBadge label={taskDefinitionLabel(task.type, text.etcLabel)} color={taskTypeColor(task.type)} />
{/snippet}

<div class="@container">
	<div class="grid gap-6 @2xl:grid-cols-[minmax(0,1fr)_16rem] @2xl:gap-8">
		<aside class="@2xl:col-start-2 @2xl:row-start-1">
			<dl class="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-3 rounded-lg border p-4 text-sm">
				{#if task.participantIDs.length}
					{@render field(text.participants, participants)}
				{/if}
				{#if hasTaskRequestProvenance(task)}
					{@render field(text.requester, requester)}
				{/if}
				{#if task.size}
					{@render field(text.size, size)}
				{/if}
				{#if task.business}
					{@render field(text.business, business)}
				{/if}
				{@render field(text.type, type)}
				{#if weekRange}
					{@render field(text.week, week)}
				{/if}
				{@render field(text.startDate, start)}
				{@render field(text.endDate, end)}
				{#if parentTask}
					{@render field(text.relationships.parent, parent)}
				{/if}
			</dl>
			{#if !canEditTask}
				<p class="mt-4 text-xs leading-5 text-muted-foreground">{text.readOnly}</p>
			{/if}
		</aside>
		<div class="flex min-w-0 flex-col gap-6 @2xl:col-start-1 @2xl:row-start-1">
			{@render body()}
		</div>
	</div>
</div>
