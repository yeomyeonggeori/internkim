<script lang="ts">
	import PlusIcon from '@lucide/svelte/icons/plus';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { toast } from 'svelte-sonner';
	import { copyText } from '$lib/hooks/use-clipboard.svelte';
	import { taskLinkOf } from './task-link';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { Button } from '$lib/components/ui/button';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { isTaskStatusCompleted } from './task-status';
	import { statusIconClass } from './task-style';
	import { taskStatusIcon } from './task-status-style';
	import { buildTaskChildProgress } from './task-relationships';
	import TaskChildProgressRing from './task-child-progress-ring.svelte';
	import TaskDetailCard from './task-detail-card.svelte';
	import { taskShortDateRangeText } from './task-date-range';
	import type { TaskRelationshipsText } from './task-editor-types';
	import type { Task } from './task-types';

	type Props = {
		task: Task;
		children: Task[];
		text: TaskRelationshipsText;
		statusLabel: (status: string) => string;
		canManage: boolean;
		pendingTaskIDs: string[];
		onOpenTask: (task: Task) => void;
		onCreateChild: (parentTaskID: string) => void;
		onDetachChild: (childTaskID: string) => void;
	};

	let { task, children, text, statusLabel, canManage, pendingTaskIDs, onOpenTask, onCreateChild, onDetachChild }: Props = $props();

	const currentYear = new Date().getFullYear();
	const progress = $derived(buildTaskChildProgress(task.id, children));

	function progressLabel(childProgress: { completed: number; total: number }): string {
		return text.progressLabel.replace('{completed}', String(childProgress.completed)).replace('{total}', String(childProgress.total));
	}

	async function copyTaskLink(taskID: string): Promise<void> {
		if ((await copyText(taskLinkOf(taskID, new URL(window.location.href)))) === 'success') toast.success(text.linkCopied);
	}
</script>

{#snippet createChildButton()}
	<Button variant="outline" size="sm" class="gap-1.5 self-start" onclick={() => onCreateChild(task.id)}>
		<PlusIcon />
		{text.createChild}
	</Button>
{/snippet}

{#snippet childProgressAside()}
	{#if progress}
		<TaskChildProgressRing {progress} label={progressLabel(progress)} />
	{/if}
{/snippet}

{#if children.length > 0}
	<TaskDetailCard title={text.children} label={text.children} aside={childProgressAside}>
		<ul class="divide-y">
			{#each children as childTask (childTask.id)}
				{@const isCompleted = isTaskStatusCompleted(childTask.status)}
				{@const ChildStatusIcon = taskStatusIcon(childTask.status)}
				<li class="flex items-start gap-1 pr-2 transition-colors hover:bg-muted/50 data-[pending=true]:opacity-55" data-pending={pendingTaskIDs.includes(childTask.id)}>
					<button
						type="button"
						class="flex min-w-0 flex-1 items-start gap-3 py-2.5 pl-4 text-left text-sm outline-none focus-visible:bg-muted/50"
						data-task-relationship-task={childTask.id}
						onclick={() => onOpenTask(childTask)}
					>
						<span class={`mt-0.5 inline-flex shrink-0 ${statusIconClass(childTask.status)}`} aria-label={statusLabel(childTask.status)}>
							<ChildStatusIcon class="size-4" />
						</span>
						<span class={['min-w-0 flex-1 break-words leading-5', isCompleted && 'text-muted-foreground']}>{childTask.content}</span>
						<span class="shrink-0 text-xs leading-5 tabular-nums text-muted-foreground">
							{taskShortDateRangeText(childTask.startDate, childTask.endDate, currentYear)}
						</span>
						<PersonAvatar name={childTask.ownerName} seed={childTask.ownerID || childTask.ownerName} memberID={childTask.ownerID} class="size-5 shrink-0" />
					</button>
					<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="ghost" size="icon-xs" class="mt-2" aria-label={text.moreActions} disabled={pendingTaskIDs.includes(childTask.id)}>
										<EllipsisIcon />
									</Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end" sideOffset={6} class="min-w-44">
								<DropdownMenu.Item onclick={() => void copyTaskLink(childTask.id)}>
									<CopyIcon />
									{text.copyLink}
								</DropdownMenu.Item>
								{#if canManage}
									<DropdownMenu.Item variant="destructive" onclick={() => onDetachChild(childTask.id)}>
										<Trash2Icon />
										{text.removeChild}
									</DropdownMenu.Item>
								{/if}
							</DropdownMenu.Content>
						</DropdownMenu.Root>
				</li>
			{/each}
		</ul>
		{#if canManage}
			<footer class="border-t px-4 py-3">{@render createChildButton()}</footer>
		{/if}
	</TaskDetailCard>
{:else if canManage}
	{@render createChildButton()}
{/if}
