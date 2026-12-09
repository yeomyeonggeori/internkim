<script lang="ts">
	import TaskRelationshipsSkeleton from './task-relationships-skeleton.svelte';
	import { Spinner } from '$lib/components/ui/spinner';
	import EditorSheetLayout, { mobileBottomSheetClass } from '$lib/components/editor-sheet-layout.svelte';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { Button } from '$lib/components/ui/button';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import * as Sheet from '$lib/components/ui/sheet';
	import TaskDetailNote from './task-detail-note.svelte';
	import TaskDetailView from './task-detail-view.svelte';
	import TaskDetailRelationships from './task-detail-relationships.svelte';
	import TaskStatusAction from './task-status-action.svelte';
	import TaskStatusMenu from './task-status-menu.svelte';
	import TaskDetailTimeline from './task-detail-timeline.svelte';
	import TaskChildProgressRing from './task-child-progress-ring.svelte';
	import { buildTaskChildProgress } from './task-relationships';
	import TaskEditorFields from './task-editor-fields.svelte';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import Link2Icon from '@lucide/svelte/icons/link-2';
	import XIcon from '@lucide/svelte/icons/x';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { toast } from 'svelte-sonner';
	import { copyText } from '$lib/hooks/use-clipboard.svelte';
	import { taskLinkOf } from './task-link';
	import TaskEditorParticipants from './task-editor-participants.svelte';
	import { cn } from '$lib/utils';
	import TaskRelationshipsSection from './task-relationships-section.svelte';
	import TaskDraftRelationships from './task-draft-relationships.svelte';
	import { formatTaskWeekCodeRange } from './task-week-label';
	import { taskMomentOf } from './task-date-range';
	import type { TaskEditorOption, TaskEditorText } from './task-editor-types';
	import type { TaskMember, Task } from './task-types';

	type Props = {
		taskDraft: Task | null;
		draftChildTaskIDs: string[];
		relatedTasks: Task[] | null | undefined;
		isStatusPending: boolean;
		changeTaskStatus: (status: string) => void;
		isEditingTask: boolean;
		isEditingLocked: boolean;
		members: TaskMember[];
		categoryOptions: TaskEditorOption[];
		typeOptions: TaskEditorOption[];
		sizeOptions: TaskEditorOption[];
		statusOptions: TaskEditorOption[];
		taskErrorMessage: string;
		isDeletingTask: boolean;
		pageTitle: string;
		text: TaskEditorText;
		statusLabel: (status: string) => string;
		businessColor: (business: string | null) => string;
		taskTypeColor: (type: string | null) => string;
		tasks: Task[];
		currentMemberID: string;
		pendingRelationshipTaskIDs: string[];
		memberEmail: (memberID: string) => string;
		setParticipantIDs: (memberIDs: string[]) => void;
		removeParticipantID: (memberID: string) => void;
		canRemoveParticipant: (task: Task, memberID: string) => boolean;
		saveTask: () => void;
		deleteTask: (task: Task) => Promise<void>;
		canUpdateTask: (task: Task) => boolean;
		canDeleteTask: (task: Task) => boolean;
		canManageTaskAssignment: (task: Task) => boolean;
		isOwnTask: (task: Task) => boolean;
		startEditingTask: () => void;
		closeEditor: () => void;
		openRelatedTask: (task: Task) => void;
		setTaskParent: (
			taskID: string,
			parentTaskID?: string
		) => void | boolean | Promise<void | boolean>;
		setTaskParents: (taskIDs: string[], parentTaskID: string) => boolean | Promise<boolean>;
		createChildTask: (parentTaskID: string) => void;
		hasRelationshipData: boolean;
		relationshipsReady: boolean;
		relationshipsLoadingLabel: string;
		relationshipsError: string;
		relationshipsRetryLabel: string;
		loadRelationships: () => Promise<boolean>;
	};

	let {
		taskDraft = $bindable<Task | null>(null),
		draftChildTaskIDs = $bindable<string[]>([]),
		relatedTasks,
		isStatusPending,
		changeTaskStatus,
		isEditingTask,
		isEditingLocked,
		members,
		categoryOptions,
		typeOptions,
		sizeOptions,
		statusOptions,
		taskErrorMessage,
		isDeletingTask,
		pageTitle,
		text,
		statusLabel,
		businessColor,
		taskTypeColor,
		tasks,
		currentMemberID,
		pendingRelationshipTaskIDs,
		memberEmail,
		setParticipantIDs,
		removeParticipantID,
		canRemoveParticipant,
		saveTask,
		deleteTask,
		canUpdateTask,
		canDeleteTask,
		canManageTaskAssignment,
		isOwnTask,
		startEditingTask,
		closeEditor,
		openRelatedTask,
		setTaskParent,
		setTaskParents,
		createChildTask,
		hasRelationshipData,
		relationshipsReady,
		relationshipsLoadingLabel,
		relationshipsError,
		relationshipsRetryLabel,
		loadRelationships
	}: Props = $props();

	const isMobile = new IsMobile();
	const draftRelationshipKey = 'draft';
	let requestedRelationshipTaskID = $state('');
	$effect(() => {
		if (!taskDraft) requestedRelationshipTaskID = '';
	});

	function setDraftParent(parentTaskID: string | undefined): void {
		if (taskDraft) taskDraft = { ...taskDraft, parentTaskID };
	}

	function requestRelationships(): void {
		if (!taskDraft) return;
		requestedRelationshipTaskID = taskDraft.id || draftRelationshipKey;
		void loadRelationships();
	}

	let canEditTask = $derived(taskDraft ? canUpdateTask(taskDraft) : false);
	let canRemoveTask = $derived(taskDraft ? Boolean(taskDraft.id) && canDeleteTask(taskDraft) : false);
	let canEditTaskAssignment = $derived(taskDraft ? canManageTaskAssignment(taskDraft) : false);
	let isViewingTask = $derived(Boolean(taskDraft?.id) && !isEditingTask);
	let sheetDescription = $derived(
		[formatTaskWeekCodeRange(taskDraft?.weekCode ?? ''), pageTitle].filter(Boolean).join(' · ')
	);

	let parentTask = $derived(relatedTasks?.find((relative) => relative.id === taskDraft?.parentTaskID));
	let childTasks = $derived(relatedTasks?.filter((relative) => relative.parentTaskID === taskDraft?.id) ?? []);
	let childProgress = $derived(taskDraft ? buildTaskChildProgress(taskDraft.id, childTasks) : undefined);

	let createdMoment = $derived(taskMomentOf(taskDraft?.createdAt, text.dateLocale, new Date()));

	function sheetTitle(): string {
		if (!taskDraft) return text.createTitle;
		if (taskDraft.id) return text.editTitle;
		return isOwnTask(taskDraft) ? text.createTitle : text.requestTitle;
	}

	async function copyLinkOf(task: Task): Promise<void> {
		if ((await copyText(taskLinkOf(task.id, new URL(window.location.href)))) === 'success') toast.success(text.relationships.linkCopied);
	}

	function confirmTaskDelete(task: Task): void {
		confirmDelete({
			title: text.deleteTitle,
			description: text.deleteDescription.replace('{task}', task.content),
			confirm: { text: text.deleteConfirm },
			cancel: { text: text.cancel },
			onConfirm: async () => deleteTask(task)
		});
	}
</script>

{#snippet relationships(editable: boolean, allowTaskSwitching: boolean)}
	{#if taskDraft?.id}
		{#if !editable && allowTaskSwitching && relatedTasks !== null && requestedRelationshipTaskID !== taskDraft.id}
			{#if relatedTasks === undefined}
				<TaskRelationshipsSkeleton label={relationshipsLoadingLabel} title={text.relationships.title} />
			{:else}
				<TaskDetailRelationships
					task={taskDraft}
					children={childTasks}
					text={text.relationships}
					{statusLabel}
					canManage={canEditTask}
					pendingTaskIDs={pendingRelationshipTaskIDs}
					onOpenTask={openRelatedTask}
					onCreateChild={createChildTask}
					onDetachChild={(childTaskID) => void setTaskParent(childTaskID, undefined)}
				/>
			{/if}
		{:else if requestedRelationshipTaskID !== taskDraft.id}
			<Button variant="outline" size="sm" class="self-start text-muted-foreground hover:text-foreground" onclick={requestRelationships}>
				<Link2Icon class="size-3.5" aria-hidden="true" />
				{text.relationships.title}
			</Button>
		{:else if hasRelationshipData}
				{#if !relationshipsReady && relationshipsError}
					<p role="status" class="text-sm text-destructive">{relationshipsError}</p><Button variant="outline" class="self-start" onclick={loadRelationships}>{relationshipsRetryLabel}</Button>
			{/if}
			<TaskRelationshipsSection
				task={taskDraft}
				{tasks}
				{currentMemberID}
				{editable}
				canManageRelationships={editable && relationshipsReady}
				pendingTaskIDs={pendingRelationshipTaskIDs}
				text={text.relationships}
				dateRangeLabel={`${text.startDate} — ${text.endDate}`}
				{taskTypeColor}
				{statusLabel}
				onOpenTask={openRelatedTask}
				onSetParent={setTaskParent}
				onSetParents={setTaskParents}
				onCreateChild={createChildTask}
				{allowTaskSwitching}
			/>
			{:else}
				{#if relationshipsError}<p role="status" class="text-sm text-destructive">{relationshipsError}</p><Button variant="outline" class="self-start" onclick={loadRelationships}>{relationshipsRetryLabel}</Button>
				{:else}<TaskRelationshipsSkeleton label={relationshipsLoadingLabel} title={text.relationships.title} />{/if}
		{/if}
	{:else if taskDraft}
		{#if !hasRelationshipData && requestedRelationshipTaskID !== draftRelationshipKey}
			<Button variant="outline" size="sm" class="self-start text-muted-foreground hover:text-foreground" onclick={requestRelationships}>
				<Link2Icon class="size-3.5" aria-hidden="true" />
				{text.relationships.title}
			</Button>
		{:else if hasRelationshipData}
			<TaskDraftRelationships
				{taskDraft}
				childTaskIDs={draftChildTaskIDs}
				{tasks}
				{currentMemberID}
				editable={editable && relationshipsReady}
				text={text.relationships}
				dateRangeLabel={`${text.startDate} — ${text.endDate}`}
				{taskTypeColor}
				{statusLabel}
				onOpenTask={openRelatedTask}
				onSetParent={setDraftParent}
				onSetChildren={(childTaskIDs) => (draftChildTaskIDs = childTaskIDs)}
			/>
		{:else if relationshipsError}
			<p role="status" class="text-sm text-destructive">{relationshipsError}</p><Button variant="outline" class="self-start" onclick={loadRelationships}>{relationshipsRetryLabel}</Button>
		{:else}
			<TaskRelationshipsSkeleton label={relationshipsLoadingLabel} title={text.relationships.title} />
		{/if}
	{/if}
{/snippet}

<Sheet.Root open={taskDraft !== null} onOpenChange={(open) => {
	if (!open) closeEditor();
}}>
	<Sheet.Content
		side={!isViewingTask && isMobile.current ? 'bottom' : 'right'}
		class={cn(
			'w-full gap-0',
			isViewingTask
				? 'sm:max-w-xl lg:max-w-3xl'
				: cn(
						mobileBottomSheetClass,
						'sm:max-w-[520px] sm:data-[side=right]:inset-auto sm:data-[side=right]:top-1/2 sm:data-[side=right]:right-auto sm:data-[side=right]:bottom-auto sm:data-[side=right]:left-1/2 sm:data-[side=right]:h-auto sm:data-[side=right]:max-h-[min(88dvh,780px)] sm:data-[side=right]:w-[calc(100vw-2rem)] sm:data-[side=right]:-translate-x-1/2 sm:data-[side=right]:-translate-y-1/2 sm:data-[side=right]:rounded-xl sm:data-[side=right]:border sm:data-[side=right]:shadow-2xl sm:data-[side=right]:data-open:slide-in-from-right-0 sm:data-[side=right]:data-closed:slide-out-to-right-0 sm:data-[side=right]:data-open:zoom-in-95 sm:data-[side=right]:data-closed:zoom-out-95'
					)
		)}
		showCloseButton={false}
	>
		{#if taskDraft && isViewingTask}
			<Sheet.Header class="gap-3 border-b px-6 pt-4 pb-4 pr-4">
				<div class="flex items-start gap-1">
					<Sheet.Title class="min-w-0 text-[22px] leading-snug font-semibold tracking-tight text-balance break-words">
						{taskDraft.content}
					</Sheet.Title>
					{#if canEditTask}
						<Button variant="ghost" size="icon-sm" class="mt-0.5 shrink-0 text-muted-foreground" aria-label={text.editTaskTitle} onclick={startEditingTask} disabled={isEditingLocked}>
							<PencilIcon />
						</Button>
					{/if}
					<div class="ml-auto flex shrink-0 items-center gap-0.5 pl-2">
						<Button variant="ghost" size="icon-sm" class="text-muted-foreground" aria-label={text.relationships.copyLink} onclick={() => taskDraft && void copyLinkOf(taskDraft)}>
							<CopyIcon />
						</Button>
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="ghost" size="icon-sm" class="text-muted-foreground" aria-label={text.moreTaskActions}>
										<EllipsisIcon />
									</Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end" sideOffset={6} class="min-w-44">
								<DropdownMenu.Item onclick={() => taskDraft && void copyLinkOf(taskDraft)}>
									<CopyIcon />
									{text.relationships.copyLink}
								</DropdownMenu.Item>
								{#if canRemoveTask}
									<DropdownMenu.Item variant="destructive" onclick={() => taskDraft && confirmTaskDelete(taskDraft)}>
										<Trash2Icon />
										{text.deleteAction}
									</DropdownMenu.Item>
								{/if}
							</DropdownMenu.Content>
						</DropdownMenu.Root>
						<Sheet.Close>
							{#snippet child({ props })}
								<Button {...props} variant="ghost" size="icon-sm" class="text-muted-foreground" aria-label={text.closeSheet}>
									<XIcon />
								</Button>
							{/snippet}
						</Sheet.Close>
					</div>
				</div>
				<div class="flex flex-wrap items-center gap-2">
					<TaskStatusMenu
						status={taskDraft.status}
						label={statusLabel(taskDraft.status)}
						{statusOptions}
						changeLabel={text.changeStatus}
						canChange={canEditTask}
						disabled={isStatusPending || isEditingLocked}
						onChangeStatus={changeTaskStatus}
					/>
					{#if childProgress}
						<TaskChildProgressRing
							progress={childProgress}
							label={text.relationships.progressLabel
								.replace('{completed}', String(childProgress.completed))
								.replace('{total}', String(childProgress.total))}
						/>
					{/if}
				</div>
			</Sheet.Header>
			<div class="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-[calc(1.25rem+var(--app-safe-bottom))]">
				<TaskDetailView task={taskDraft} {text} {businessColor} {taskTypeColor} {memberEmail} {canEditTask} {parentTask} onOpenTask={openRelatedTask}>
					{#snippet body()}
						<TaskDetailNote note={taskDraft?.note} label={text.note} emptyLabel={text.noteEmpty} createdOn={text.createdOn} {createdMoment} />
						{@render relationships(false, true)}
						{#if taskErrorMessage}
							<p class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{taskErrorMessage}</p>
						{/if}
						{#if taskDraft}
							<TaskDetailTimeline task={taskDraft} children={childTasks} text={text.timeline} locale={text.dateLocale} onOpenTask={openRelatedTask} />
						{/if}
						{#if canEditTask && taskDraft}
							<div class="flex flex-wrap items-center justify-end gap-2">
								<TaskStatusAction
									status={taskDraft.status}
									{statusOptions}
									completeLabel={text.completeTask}
									reopenLabel={text.reopenTask}
									moreLabel={text.changeStatus}
									disabled={isStatusPending || isEditingLocked}
									onChangeStatus={changeTaskStatus}
								/>
								<Button variant="outline" size="sm" class="gap-1.5" onclick={startEditingTask} disabled={isEditingLocked}>
									<PencilIcon />
									{text.editTitle}
								</Button>
							</div>
						{/if}
					{/snippet}
				</TaskDetailView>
			</div>
		{:else if taskDraft}
			<EditorSheetLayout
				title={sheetTitle()}
				description={sheetDescription}
				useSheetTitle
				showHandle
				closeLabel={text.closeSheet}
				onClose={closeEditor}
				submitLabel={text.save}
				submitDisabled={!taskDraft.content.trim()}
				onSubmit={canEditTask ? saveTask : undefined}
				bodyClass="space-y-5 sm:px-6 sm:py-5"
			>
				{#snippet leadingFooter()}
					{#if canRemoveTask}
						<Button
							variant="ghost"
							size="sm"
							class="text-destructive hover:bg-destructive/10 hover:text-destructive shrink-0"
							onclick={() => {
								if (taskDraft) confirmTaskDelete(taskDraft);
							}}
							disabled={isDeletingTask}
							aria-busy={isDeletingTask}
						>
							{#if isDeletingTask}<Spinner aria-hidden="true" />{/if}
							{isDeletingTask ? text.deleting : text.deleteAction}
						</Button>
					{/if}
				{/snippet}
				<TaskEditorFields
					bind:taskDraft
					{categoryOptions}
					{typeOptions}
					{sizeOptions}
					{statusOptions}
					{canEditTask}
					{text}
					{statusLabel}
					{memberEmail}
				/>
				<div class="space-y-4 border-t border-border/50 pt-4">
					<TaskEditorParticipants
						{taskDraft}
						{members}
						{canEditTask}
						{canEditTaskAssignment}
						{text}
						{setParticipantIDs}
						{removeParticipantID}
						{canRemoveParticipant}
					/>
					{@render relationships(canEditTask, false)}
				</div>
				{#if taskErrorMessage}
					<p class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{taskErrorMessage}</p>
				{/if}
			</EditorSheetLayout>
		{/if}
	</Sheet.Content>
</Sheet.Root>
