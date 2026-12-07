<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
	import { Button } from '$lib/components/ui/button';
	import * as ButtonGroup from '$lib/components/ui/button-group';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { isTaskStatusCompleted, taskStatus } from './task-status';
	import { statusIconClass } from './task-style';
	import type { TaskEditorOption } from './task-editor-types';

	type Props = {
		status: string;
		statusOptions: TaskEditorOption[];
		completeLabel: string;
		reopenLabel: string;
		moreLabel: string;
		disabled: boolean;
		onChangeStatus: (status: string) => void;
	};

	let { status, statusOptions, completeLabel, reopenLabel, moreLabel, disabled, onChangeStatus }: Props = $props();

	const isCompleted = $derived(isTaskStatusCompleted(status));
	const otherOptions = $derived(statusOptions.filter((option) => option.value !== status));
</script>

<ButtonGroup.Root>
	<Button
		variant="outline"
		size="sm"
		class="gap-1.5"
		{disabled}
		onclick={() => onChangeStatus(isCompleted ? taskStatus.inProgress : taskStatus.completed)}
	>
		{#if isCompleted}
			<RotateCcwIcon />
			{reopenLabel}
		{:else}
			<CircleCheckIcon class={statusIconClass(taskStatus.completed)} />
			{completeLabel}
		{/if}
	</Button>
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" size="icon-sm" aria-label={moreLabel} {disabled}>
					<ChevronDownIcon />
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" sideOffset={6}>
			{#each otherOptions as option (option.value)}
				<DropdownMenu.Item onclick={() => onChangeStatus(option.value)}>{option.label}</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</ButtonGroup.Root>
