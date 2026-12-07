<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { Badge } from '$lib/components/ui/badge';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { taskStatusIcon, taskStatusVariant } from './task-status-style';
	import type { TaskEditorOption } from './task-editor-types';

	type Props = {
		status: string;
		label: string;
		statusOptions: TaskEditorOption[];
		changeLabel: string;
		canChange: boolean;
		disabled: boolean;
		onChangeStatus: (status: string) => void;
	};

	let { status, label, statusOptions, changeLabel, canChange, disabled, onChangeStatus }: Props = $props();

	const StatusIcon = $derived(taskStatusIcon(status));
	const otherOptions = $derived(statusOptions.filter((option) => option.value !== status));
</script>

{#snippet badge(showsChevron: boolean)}
	<Badge variant={taskStatusVariant(status)} class="h-6 gap-1 px-2">
		<StatusIcon data-icon="inline-start" aria-hidden="true" />
		{label}
		{#if showsChevron}<ChevronDownIcon aria-hidden="true" class="opacity-70" />{/if}
	</Badge>
{/snippet}

{#if canChange}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger {disabled}>
			{#snippet child({ props })}
				<button {...props} type="button" class="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-55" aria-label={`${changeLabel}: ${label}`}>
					{@render badge(true)}
				</button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="start" sideOffset={6} class="min-w-40">
			{#each otherOptions as option (option.value)}
				{@const OptionIcon = taskStatusIcon(option.value)}
				<DropdownMenu.Item onclick={() => onChangeStatus(option.value)}>
					<OptionIcon />
					{option.label}
				</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{:else}
	{@render badge(false)}
{/if}
