<script lang="ts">
	import { localDateKey } from '$lib/local-day';
	import './task-board-layout.css';
	import { Button } from '$lib/components/ui/button';
	import * as Empty from '$lib/components/ui/empty';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import { cn } from '$lib/utils';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TaskBoardCard from './task-board-card.svelte';
	import { TaskBoardDragController } from './task-board-drag-controller.svelte';
	import type { TaskBoardMoveRequest } from './task-board-drag';
	import { taskBoardViewportHeight } from './task-board-viewport-height';
	import { buildTaskBoard, isTaskBoardStatus, isTaskPastItsEnd, type TaskBoardWeekPosition } from './task-board-model';
	import { taskStatusIcon } from './task-status-style';
	import { statusIconClass } from './task-style';
	import { buildTaskChildProgressByParent, type TaskChildProgress } from './task-relationships';
	import {
		canCreateTaskInColumn,
		shouldHideEmptyRequestColumn,
		type TaskBoardParticipantScope
	} from './task-board-participant-scope';
	import type { Task } from './task-types';

	type BoardText = {
		addTask: string;
		addTaskShort: string;
		taskCount: string;
		pastItsEnd: string;
	};

	type Props = {
		tasks: Task[];
		allTasks: Task[];
		serverChildProgress?: Record<string, TaskChildProgress>;
		boardText: BoardText;
		etcLabel: string;
		statusLabel: (status: string) => string;
		openTask: (task: Task) => void;
		createTask?: (status?: string) => void;
		moveTask: (request: TaskBoardMoveRequest) => void | Promise<void>;
		pendingTaskIDs: string[];
		canUpdateTask: (task: Task) => boolean;
		weekStartISO?: string;
		weekEndISO?: string;
		weekPosition?: TaskBoardWeekPosition;
		businessColor: (business: string | null) => string;
		taskTypeColor: (type: string | null) => string;
		childProgressLabel: string;
		memberEmail: (memberID: string) => string;
		participantScope: TaskBoardParticipantScope;
		fitsViewport?: boolean;
		emptyLabel?: string;
		showEmpty?: boolean;
		isPending?: boolean;
	};

	let {
		tasks,
		allTasks,
		serverChildProgress,
		boardText,
		etcLabel,
		statusLabel,
		openTask,
		createTask,
		moveTask,
		pendingTaskIDs,
		canUpdateTask,
		weekStartISO = '',
		weekEndISO = '',
		weekPosition = 'current',
		businessColor,
		taskTypeColor,
		childProgressLabel,
		memberEmail,
		participantScope,
		fitsViewport = true,
		emptyLabel = '',
		showEmpty = true,
		isPending = false
	}: Props = $props();

	const columnClass = [
		'task-board-column group flex h-full min-h-0',
		'shrink-0 snap-start flex-col overflow-hidden rounded-lg border bg-muted/30',
		'@max-[559px]/task:h-auto'
	].join(' ');
	const boardScrollClass = [
		'h-[var(--task-board-height,calc(100svh-11.5rem))] min-h-80 min-w-0',
		'overflow-x-auto overflow-y-hidden px-[var(--task-board-gutter,1rem)] scroll-px-[var(--task-board-gutter,1rem)] md:px-[var(--task-board-gutter,2rem)] md:scroll-px-[var(--task-board-gutter,2rem)]',
		'snap-x snap-mandatory',
		'@max-[559px]/task:h-auto @max-[559px]/task:min-h-0 @max-[559px]/task:overflow-visible @max-[559px]/task:snap-none'
	].join(' ');
	const boardDrag = new TaskBoardDragController({
		isTaskPending,
		canUpdateTask: (task) => canUpdateTask(task),
		moveTask: (request) => moveTask(request)
	});

	const todayISO = localDateKey(new Date());
	let childProgressByParent = $derived(serverChildProgress ? new Map(Object.entries(serverChildProgress)) : buildTaskChildProgressByParent(allTasks));
	let columns = $derived(buildTaskBoard(tasks, {
		weekStartISO,
		weekEndISO,
		weekPosition,
		hideEmptyRequestColumn: shouldHideEmptyRequestColumn(participantScope),
		parentTaskIDs: new Set(childProgressByParent.keys())
	}));
	let hasNoTasks = $derived(columns.every((column) => column.tasks.length === 0));

	function addTaskLabel(status: string): string {
		return boardText.addTask.replace('{status}', statusLabel(status));
	}

	function isTaskPending(taskID: string): boolean {
		return pendingTaskIDs.includes(taskID);
	}

	function taskCountLabel(count: number): string {
		return boardText.taskCount.replace('{count}', String(count));
	}

	function createTaskInColumn(status: string): void {
		if (!createTask || !isTaskBoardStatus(status) || !canCreateTaskInColumn(status, participantScope)) return;
		createTask(status);
	}
</script>

{#if hasNoTasks && showEmpty && emptyLabel}
	<Empty.Root class="border @[560px]/task:hidden">
		<Empty.Header>
			<Empty.Title>{emptyLabel}</Empty.Title>
		</Empty.Header>
	</Empty.Root>
{/if}

<div class={cn('sticky top-0 -mx-[var(--task-board-gutter,1rem)] min-w-0 bg-background @max-[559px]/task:static md:-mx-[var(--task-board-gutter,2rem)]', hasNoTasks && showEmpty && emptyLabel && '@max-[559px]/task:hidden')}>
	<div class={boardScrollClass} data-task-board-scroll use:taskBoardViewportHeight={fitsViewport}>
		<div class="flex h-full min-w-max gap-3 pr-[var(--task-board-gutter,1rem)] @max-[559px]/task:min-w-0 @max-[559px]/task:flex-col @max-[559px]/task:gap-3 @max-[559px]/task:pr-0 md:pr-[var(--task-board-gutter,2rem)]">
			{#each columns as column (column.status)}
				{@const StatusIcon = taskStatusIcon(column.status)}
				<section
					class={columnClass}
					role="group"
					aria-label={statusLabel(column.status)}
					data-task-board-column={column.status}
					ondragover={(event) => boardDrag.handleColumnDragOver(event, column.status, column.tasks)}
					ondrop={(event) => boardDrag.handleColumnDrop(event, column.status, column.tasks)}
				>
					<header class={cn('flex h-11 items-center justify-between gap-3 border-b bg-card pl-3 pr-2', column.tasks.length === 0 && !isPending && '@max-[559px]/task:border-b-0')}>
						<div class="flex min-w-0 items-center gap-2">
							<StatusIcon class={cn('size-4 shrink-0', statusIconClass(column.status))} aria-hidden="true" />
							<h3 class="truncate text-sm font-semibold text-foreground">{statusLabel(column.status)}</h3>
							{#if isPending}
								<Skeleton class="h-[18px] w-5 rounded-[6px]" aria-hidden="true" />
							{:else}
								<UnreadBadge
									label={String(column.tasks.length)}
									tone={column.status === 'requested' && column.tasks.length > 0 ? 'destructive' : 'muted'}
									aria-label={taskCountLabel(column.tasks.length)}
									data-task-board-task-count
								/>
							{/if}
						</div>
						{#if createTask && !isPending}
							<Button
								type="button"
								variant="ghost"
								size="icon-xs"
								class="shrink-0"
								aria-label={addTaskLabel(column.status)}
								title={addTaskLabel(column.status)}
								disabled={!canCreateTaskInColumn(column.status, participantScope)}
								onclick={() => createTaskInColumn(column.status)}
							>
								<PlusIcon class="size-3.5" />
							</Button>
						{/if}
					</header>

					<div
						class={cn('no-scrollbar relative flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-3 pt-3 @max-[559px]/task:overflow-visible', column.tasks.length === 0 && !isPending && '@max-[559px]/task:hidden')}
						role="list"
						aria-label={statusLabel(column.status)}
						ondragover={(event) => boardDrag.handleColumnDragOver(event, column.status, column.tasks)}
						ondrop={(event) => boardDrag.handleColumnDrop(event, column.status, column.tasks)}
					>
						<div class="flex flex-1 flex-col gap-2">
							{#if isPending}
								<div class="animate-skeleton-still space-y-1 rounded-md border border-border/80 bg-card px-3 py-2 shadow-xs" aria-hidden="true" data-task-board-card-skeleton>
									<div class="flex h-5 items-center"><Skeleton class="h-4 w-4/5" /></div>
									<div class="flex h-5 items-center"><Skeleton class="h-3 w-2/5" /></div>
								</div>
							{/if}
							{#each column.tasks as task (task.id)}
								<div role="listitem">
									<TaskBoardCard
										{task}
										childProgress={childProgressByParent.get(task.id)}
										{memberEmail}
										isPastItsEnd={isTaskPastItsEnd(task, todayISO)}
										pastItsEndLabel={boardText.pastItsEnd}
										{businessColor}
										{taskTypeColor}
										{childProgressLabel}
										{etcLabel}
										{openTask}
										isPending={isTaskPending(task.id)}
										isReadOnly={!canUpdateTask(task)}
										onTaskDragStart={boardDrag.handleTaskDragStart}
										onTaskDragEnd={boardDrag.handleTaskDragEnd}
									/>
								</div>
							{:else}
								{#if showEmpty && emptyLabel}
									<Empty.Root class="@max-[559px]/task:hidden">
										<Empty.Header>
											<Empty.Title>{emptyLabel}</Empty.Title>
										</Empty.Header>
									</Empty.Root>
								{/if}
							{/each}

							<div
								class="space-y-2 @max-[559px]/task:hidden"
								role="listitem"
								data-task-board-drop-zone={column.status}
								ondragover={(event) => boardDrag.handleColumnDragOver(event, column.status, column.tasks)}
								ondrop={(event) => boardDrag.handleColumnDrop(event, column.status, column.tasks)}
							>
								{#if createTask && !isPending}
									<Button
										type="button"
										variant="ghost"
										size="sm"
										class="h-8 w-full justify-center text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:pointer-events-auto @[560px]/task:opacity-0 @[560px]/task:pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto"
										aria-label={addTaskLabel(column.status)}
										title={addTaskLabel(column.status)}
										data-task-board-footer-add-task={column.status}
										disabled={!canCreateTaskInColumn(column.status, participantScope)}
										onclick={() => createTaskInColumn(column.status)}
									>
										<PlusIcon class="size-4" />
										<span>{boardText.addTaskShort}</span>
									</Button>
								{/if}
							</div>

						</div>
					</div>
				</section>
			{/each}
		</div>
	</div>
</div>
