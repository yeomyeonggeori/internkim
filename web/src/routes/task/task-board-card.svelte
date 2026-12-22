<script lang="ts">
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import PersonAvatarStack from '$lib/components/person-avatar-stack.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { cn } from '$lib/utils';
	import * as Card from '$lib/components/ui/card';
	import { buildTaskBoardCardDisplay } from './task-board-card-model';
	import TaskChildProgress from './task-child-progress.svelte';
	import TaskDateRange from './task-date-range.svelte';
	import ClockAlertIcon from '@lucide/svelte/icons/clock-alert';
	import DefinitionBadge from '$lib/components/definition-badge.svelte';
	import { sizeBadgeClass } from './task-style';
	import { taskDefinitionBadgeStyle } from './task-definition-colors';
	import { isOptimisticTaskID } from './task-persistence';
	import { prefetchTaskDetail } from './task-editor-controller.svelte';
	import { intentPrefetch } from '$lib/ux';
	import type { TaskChildProgress as ChildProgress } from './task-relationships';
	import type { Task } from './task-types';
	import type { Snippet } from 'svelte';

	type Props = {
		task: Task;
		etcLabel: string;
		openTask: (task: Task) => void;
		isPending?: boolean;
		isReadOnly?: boolean;
		isDraggable?: boolean;
		onTaskDragStart?: (event: DragEvent, task: Task) => void;
		onTaskDragEnd?: (event: DragEvent, task: Task) => void;
		primaryParticipantChip?: Snippet;
		content?: Snippet;
		isInteractive?: boolean;
		memberEmail?: (memberID: string) => string;
		isPastItsEnd?: boolean;
		pastItsEndLabel?: string;
		businessColor?: (business: string | null) => string;
		taskTypeColor?: (type: string | null) => string;
		childProgress?: ChildProgress;
		childProgressLabel?: string;
	};

	let {
		task,
		etcLabel,
		openTask,
		isPending = false,
		isReadOnly = false,
		isDraggable = true,
		onTaskDragStart,
		onTaskDragEnd,
		primaryParticipantChip,
		content,
		isInteractive = true,
		memberEmail = () => '',
		isPastItsEnd = false,
		pastItsEndLabel = '',
		businessColor = () => '#64748b',
		taskTypeColor = () => '#64748b',
		childProgress,
		childProgressLabel = '{completed} / {total}'
	}: Props = $props();

	let isOptimistic = $derived(isOptimisticTaskID(task.id));
	let isDisabled = $derived(isPending || isOptimistic);
	let canDrag = $derived(isInteractive && isDraggable && !isDisabled && !isReadOnly);
	let isDragging = $state(false);
	let cardClass = $derived([
		'task-board-card gap-0 rounded-md border border-border/80 bg-card p-0 select-none in-[.task-board-column]:border-transparent',
		'outline-none ring-0 shadow-xs transition-[background-color,box-shadow,opacity]',
		isOptimistic
			? 'pointer-events-none opacity-75'
			: isPending
				? 'cursor-progress opacity-60 ring-1 ring-primary/20'
				: !isInteractive
					? 'cursor-default'
				: canDrag
					? 'cursor-grab hover:bg-[color-mix(in_oklab,var(--card),var(--foreground)_2%)] hover:shadow-sm active:cursor-grabbing'
					: 'cursor-pointer hover:bg-[color-mix(in_oklab,var(--card),var(--foreground)_2%)] hover:shadow-sm',
		isDragging ? 'bg-card opacity-95 shadow-md' : '',
		isReadOnly ? 'bg-[color-mix(in_oklab,var(--card),var(--muted)_35%)]' : ''
	].join(' '));

	let display = $derived(buildTaskBoardCardDisplay(task, etcLabel));
	let primaryParticipantName = $derived(display.participantNames[0] ?? '');
	let primaryParticipantID = $derived(display.participantIDs[0] ?? '');
	let participants = $derived(
		display.participantNames.map((name, index) => ({
			name,
			memberID: display.participantIDs[index] ?? '',
			email: memberEmail(display.participantIDs[index] ?? '') || undefined
		}))
	);
	let participantNameList = $derived(participants.map((person) => displayPersonName(person.name)).join(', '));

	function childProgressText(progress: ChildProgress): string {
		return childProgressLabel
			.replace('{completed}', String(progress.completed))
			.replace('{total}', String(progress.total));
	}

	function openCurrentTask(): void {
		if (isDisabled || !isInteractive) return;
		openTask(task);
	}

	function handleTaskDragStart(event: DragEvent): void {
		onTaskDragStart?.(event, task);
		if (event.defaultPrevented) return;
		isDragging = true;
		const currentTarget = event.currentTarget;
		if (!(currentTarget instanceof HTMLElement)) return;
		currentTarget.classList.add('task-board-card-dragging');
		const { horizontalOffset, verticalOffset } = dragImageOffset(event, currentTarget);
		event.dataTransfer?.setDragImage(currentTarget, horizontalOffset, verticalOffset);
	}

	function handleTaskDragEnd(event: DragEvent): void {
		isDragging = false;
		const currentTarget = event.currentTarget;
		if (currentTarget instanceof HTMLElement) currentTarget.classList.remove('task-board-card-dragging');
		onTaskDragEnd?.(event, task);
	}

	function dragImageOffset(event: DragEvent, element: HTMLElement): { horizontalOffset: number; verticalOffset: number } {
		const bounds = element.getBoundingClientRect();
		if (event.clientX > 0 || event.clientY > 0) {
			return {
				horizontalOffset: clampNumber(event.clientX - bounds.left, 0, bounds.width),
				verticalOffset: clampNumber(event.clientY - bounds.top, 0, bounds.height)
			};
		}
		return {
			horizontalOffset: bounds.width / 2,
			verticalOffset: Math.min(bounds.height / 2, 36)
		};
	}

	function clampNumber(value: number, minimum: number, maximum: number): number {
		return Math.min(Math.max(value, minimum), maximum);
	}
</script>

<Card.Root
		class={cardClass}
		role={isInteractive && !isOptimistic ? 'button' : undefined}
		tabindex={isInteractive && !isDisabled ? 0 : undefined}
		draggable={canDrag}
		aria-disabled={isDisabled}
		data-task-board-card={task.id}
		data-task-board-pending={isDisabled ? 'true' : 'false'}
		data-task-board-dragging={isDragging ? 'true' : 'false'}
	onclick={openCurrentTask}
	onkeydown={(event) => {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			openCurrentTask();
		}
	}}
	ondragstart={handleTaskDragStart}
	ondragend={handleTaskDragEnd}
	{@attach intentPrefetch(() => {
		if (isInteractive && !isDisabled) prefetchTaskDetail(task.id);
	})}
>
	<div class="space-y-1 px-3 py-2">
		<div class="flex min-w-0 items-center justify-between gap-2">
			<div class="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
				{#if primaryParticipantChip}
					{@render primaryParticipantChip()}
				{:else if participants.length > 1}
					<PersonAvatarStack
						people={participants}
						max={3}
						class="-space-x-1"
						avatarClass="size-4 ring-1 ring-card"
						label={participantNameList}
					/>
				{:else if primaryParticipantName}
					<span class="inline-flex min-w-0 max-w-28 items-center gap-1.5">
						<PersonAvatar name={primaryParticipantName} email={memberEmail(primaryParticipantID)} memberID={primaryParticipantID} class="size-4 ring-1 ring-border/60" />

						<span class="truncate">{displayPersonName(primaryParticipantName)}</span>
					</span>
				{/if}
			</div>
			{#if task.size}
				<Badge class={`h-[18px] min-w-7 shrink-0 justify-center px-1.5 text-[11px] font-semibold leading-none ${sizeBadgeClass(task.size)}`}>{task.size}</Badge>
			{/if}
		</div>

		<div class="line-clamp-2 text-sm font-semibold leading-5 text-card-foreground">
			{#if content}{@render content()}{:else}{task.content}{/if}
		</div>

		{#if display.businessLabel || display.metadataLabels.length > 0 || task.startDate || task.endDate}
			<div class="flex flex-wrap items-center gap-1.5">
				{#if display.businessLabel}
					<Badge
						class="h-5 max-w-24 border-transparent px-1.5 py-0 text-[11px] font-medium shadow-none"
						style={taskDefinitionBadgeStyle(businessColor(task.business))}
					>
						{display.businessLabel}
					</Badge>
				{/if}
				{#each display.metadataLabels as label}
					<DefinitionBadge {label} color={taskTypeColor(label)} class="max-w-24" />
				{/each}
				{#if task.startDate || task.endDate}
					<Badge
						variant={isPastItsEnd ? 'destructive' : 'secondary'}
						class={cn(
							'h-5 max-w-full gap-1 rounded-md px-1.5 py-0 text-[11px] font-medium shadow-none',
							!isPastItsEnd && 'bg-muted text-foreground/75'
						)}
						title={isPastItsEnd ? pastItsEndLabel : undefined}
					>
						{#if isPastItsEnd}
							<ClockAlertIcon class="size-3 shrink-0" aria-hidden="true" />
							<span class="sr-only">{pastItsEndLabel}</span>
						{/if}
						<TaskDateRange startDate={task.startDate} endDate={task.endDate} />
					</Badge>
				{/if}
			</div>
		{/if}

		{#if childProgress}
			<TaskChildProgress progress={childProgress} label={childProgressText(childProgress)} />
		{/if}
	</div>
</Card.Root>

<style>
	:global(.task-board-card-dragging) {
		background: var(--card) !important;
		border-color: var(--border) !important;
		box-shadow: 0 8px 16px color-mix(in oklab, var(--foreground) 12%, transparent) !important;
		opacity: 0.96;
	}
</style>
