<script lang="ts">
	import DatePicker from '$lib/components/date-picker.svelte';
	import { Input } from '$lib/components/ui/input';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as Select from '$lib/components/ui/select';
	import PersonChip from '$lib/components/person-chip.svelte';
	import {
		isTaskStatusRejected,
		isTaskStatusRequested,
		isTaskStatusStopped
	} from './task-status';
	import { hasTaskRequestProvenance } from './task-options';
	import { taskDefinitionLabel, taskDefinitionOptionValue, taskDefinitionValueFromOption } from './task-workspace-model';
	import type { TaskEditorOption, TaskEditorText } from './task-editor-types';
	import type { Task } from './task-types';

	type Props = {
		taskDraft: Task;
		categoryOptions: TaskEditorOption[];
		typeOptions: TaskEditorOption[];
		sizeOptions: TaskEditorOption[];
		statusOptions: TaskEditorOption[];
		canEditTask: boolean;
		text: TaskEditorText;
		statusLabel: (status: string) => string;
		memberEmail: (memberID: string) => string;
	};

	let {
		taskDraft = $bindable<Task>(),
		categoryOptions,
		typeOptions,
		sizeOptions,
		statusOptions,
		canEditTask,
		text,
		statusLabel,
		memberEmail
	}: Props = $props();

	let businessSelectValue = $derived(taskDefinitionOptionValue(taskDraft.business));
	let typeSelectValue = $derived(taskDefinitionOptionValue(taskDraft.type));
	let unchosenLabel = $derived(taskDraft.id ? text.etcLabel : text.automaticLabel);

	function updateBusiness(value: string): void {
		taskDraft.business = taskDefinitionValueFromOption(value);
	}

	function updateType(value: string): void {
		taskDraft.type = taskDefinitionValueFromOption(value);
	}
</script>

<div class="space-y-3">
	<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
		{text.content}
		<Input
			bind:value={taskDraft.content}
			placeholder={text.contentPlaceholder}
			class="h-10 text-[15px] font-medium"
			disabled={!canEditTask}
		/>
	</label>
	<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
		{text.note}
		<Textarea
			bind:value={taskDraft.note}
			rows={3}
			class="max-h-52 min-h-[84px]! resize-none text-sm"
			placeholder={text.notePlaceholder}
			disabled={!canEditTask || taskDraft.note === undefined}
		/>
	</label>
</div>

<div class="grid gap-3 border-t border-border/50 pt-4 sm:grid-cols-2">
	{#if hasTaskRequestProvenance(taskDraft)}
		<div class="grid gap-1.5 text-xs font-medium text-muted-foreground sm:col-span-2">
			<span>{text.requester}</span>
			<div class="flex h-8 items-center">
				<PersonChip
					name={taskDraft.requesterName || memberEmail(taskDraft.requesterID || '') || taskDraft.requesterID || text.requesterUnavailable}
					email={memberEmail(taskDraft.requesterID || '')}
					seed={taskDraft.requesterID || taskDraft.requesterName || text.requesterUnavailable}
				/>
			</div>
		</div>
	{/if}
	<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
		{text.status}
		<Select.Root type="single" bind:value={taskDraft.status} disabled={!canEditTask}>
			<Select.Trigger class="w-full">
				{statusLabel(taskDraft.status)}
			</Select.Trigger>
			<Select.Content><Select.Group>
				{#each statusOptions as option (option.value)}
					<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
				{/each}
			</Select.Group></Select.Content>
		</Select.Root>
	</label>
	{#if categoryOptions.length > 1}
		<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
			{text.business}
			<Select.Root type="single" value={businessSelectValue} onValueChange={updateBusiness} disabled={!canEditTask}>
				<Select.Trigger class="w-full">
					{taskDefinitionLabel(taskDraft.business, unchosenLabel)}
				</Select.Trigger>
				<Select.Content><Select.Group>
					{#each categoryOptions as option (option.value)}
						<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
					{/each}
				</Select.Group></Select.Content>
			</Select.Root>
		</label>
	{/if}
	<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
		{text.type}
		<Select.Root type="single" value={typeSelectValue} onValueChange={updateType} disabled={!canEditTask}>
			<Select.Trigger class="w-full">
				{taskDefinitionLabel(taskDraft.type, unchosenLabel)}
			</Select.Trigger>
			<Select.Content><Select.Group>
				{#each typeOptions as option (option.value)}
					<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
				{/each}
			</Select.Group></Select.Content>
		</Select.Root>
	</label>
	<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
		{text.size}
		<Select.Root type="single" bind:value={taskDraft.size} disabled={!canEditTask}>
			<Select.Trigger class="w-full">
				{sizeOptions.find((option) => option.value === taskDraft.size)?.label ?? (taskDraft.id ? '-' : text.automaticLabel)}
			</Select.Trigger>
			<Select.Content><Select.Group>
				{#each sizeOptions as option (option.value)}
					<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
				{/each}
			</Select.Group></Select.Content>
		</Select.Root>
	</label>
</div>

<div class="space-y-2 border-t border-border/50 pt-4">
	<div class="grid gap-3 sm:grid-cols-2">
		<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
			{text.startDate}
			<DatePicker bind:value={taskDraft.startDate} disabled={!canEditTask} clearable />
		</label>
		<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
			{text.endDate}
			<DatePicker bind:value={taskDraft.endDate} disabled={!canEditTask} clearable />
		</label>
	</div>
	<p class="text-[11px] leading-relaxed text-muted-foreground/80">{text.dateRule}</p>
</div>
