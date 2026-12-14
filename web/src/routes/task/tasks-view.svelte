<script lang="ts">
	import { localDateKey } from '$lib/local-day';
	import TaskFilters from './task-filters.svelte';
	import TaskFilterChips from './task-filter-chips.svelte';
	import TaskSettingsMenu from './task-settings-menu.svelte';
	import BoardIcon from '@lucide/svelte/icons/square-kanban';
	import TableIcon from '@lucide/svelte/icons/table-2';
	import RoadmapIcon from '@lucide/svelte/icons/chart-gantt';
	import ReportIcon from '@lucide/svelte/icons/chart-pie';
	import type { Snippet } from 'svelte';
	import TaskListView from './task-list-view.svelte';
	import TaskEditor from './task-editor.svelte';
	import TaskQuickAdd from './task-quick-add.svelte';
	import TaskWeekSelector from './task-week-selector.svelte';
	import TaskRoadmapWeekSelector from './task-roadmap-week-selector.svelte';
	import TaskRoadmap from './task-roadmap.svelte';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { shiftTaskRoadmapDate, tasksWithinPeriod } from './task-roadmap-model';
	import { taskRoadmapDayCount, taskRoadmapWideDayCount } from './task-roadmap-window';
	import { isTaskViewTab, type TaskViewTab } from './task-view-memory';
	import TaskBoard from './task-board.svelte';
	import TaskChildCompletionDialog from './task-child-completion-dialog.svelte';
	import { taskBoardWeekPosition } from './task-board-week-position';
	import * as Tabs from '$lib/components/ui/tabs';
	import ViewTabs, { type ViewTab } from '$lib/components/view-tabs.svelte';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { createTasksController } from './tasks-controller.svelte';
	import type { LoadTask } from './task-load-tracker';
	import type { OptimisticTaskMutator } from './task-persistence';
	import { relationshipTasksWithSnapshot } from './task-relationship-snapshot';
	import type { Task, TaskSummary } from './task-types';
	import { taskText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type TaskPageText = PageText<typeof taskText>;

	type Props = {
		summary: TaskSummary | null;
		awaitedSummary: TaskSummary | null;
		shownWeek: TaskSummary['week'] | undefined;
		canNavigateWeek: boolean;
		focusedTask: Task | null;
		text: TaskPageText;
		isLoading: boolean;
		isPendingRead: boolean;
		loadError: string;
		relationshipHistory: Task[] | null;
		isRelationshipHistoryReady: boolean;
		relationshipHistoryError: string;
		loadRelationshipHistory: () => Promise<boolean>;
		loadTask: LoadTask;
		selectWeek: (weekCode: string) => void;
		applyOptimistic?: OptimisticTaskMutator;
		setPageErrorMessage: (message: string) => void;
		report: Snippet;
		taskViewTab: TaskViewTab;
		roadmapStartISO: string;
		selectTab: (tab: TaskViewTab) => void;
		selectRoadmapStart: (startISO: string) => void;
		isWindowShown: boolean;
		isAdmin: boolean;
		openDefinitions: () => void;
		openInvitations: () => void;
	};

	let { summary, awaitedSummary, shownWeek, canNavigateWeek, focusedTask, text, isLoading, isPendingRead, loadError, relationshipHistory, isRelationshipHistoryReady, relationshipHistoryError, loadRelationshipHistory, loadTask, selectWeek, applyOptimistic, setPageErrorMessage, report, taskViewTab, roadmapStartISO, selectTab, selectRoadmapStart, isWindowShown, isAdmin, openDefinitions, openInvitations }: Props = $props();

	const page = createTasksController();
	let relationshipTasks = $derived(relationshipHistory ? relationshipTasksWithSnapshot(page.tasks(), relationshipHistory) : page.tasks());
	let relationshipsReady = $derived(isRelationshipHistoryReady && !isLoading);
	const todayISO = localDateKey(new Date());
	const isPhoneViewport = new IsMobile();
	const roadmapNarrowContainerWidth = 820;
	let taskContainerWidth = $state(0);
	const hasNothingToShow = $derived(!summary && !isPendingRead);
	const taskViewTabs: ViewTab[] = $derived([
		{ value: 'board', label: text.task.viewTabs.board, icon: BoardIcon },
		{ value: 'list', label: text.task.viewTabs.list, icon: TableIcon, disabled: hasNothingToShow },
		{ value: 'roadmap', label: text.task.viewTabs.roadmap, icon: RoadmapIcon, disabled: hasNothingToShow },
		{ value: 'report', label: text.task.viewTabs.report, icon: ReportIcon, disabled: hasNothingToShow }
	]);
	const isAwaitingWindow = $derived(!isWindowShown && !loadError);
	const showEmpty = $derived(isWindowShown && !isLoading && !loadError);
	const boardSummary = $derived(isWindowShown ? summary : awaitedSummary);
	const listTasks = $derived(
		isWindowShown ? page.filteredTasks() : tasksWithinPeriod(page.filteredTasks(), shownWeek?.startISO ?? '', shownWeek?.endISO ?? '')
	);
	const holdsRoadmapTasks = $derived(summary?.window.kind === 'period');
	const roadmapTasks = $derived(
		holdsRoadmapTasks
			? page.filteredTasks()
			: tasksWithinPeriod(page.filteredTasks(), roadmapStartISO, shiftTaskRoadmapDate(roadmapStartISO, taskRoadmapWideDayCount - 1))
	);
	let roadmapDayCount = $derived(
		taskRoadmapDayCount(taskContainerWidth > 0 ? taskContainerWidth < roadmapNarrowContainerWidth : isPhoneViewport.current)
	);
	let roadmapView = $state<ReturnType<typeof TaskRoadmap>>();
	let isFilterPanelOpen = $state(false);
	$effect(() => {
		const nextSummary = summary;
		const nextAwaitedSummary = awaitedSummary;
		const nextText = text;
		const nextLoadTask = loadTask;
		const nextApplyOptimistic = applyOptimistic;
		const nextSetPageErrorMessage = setPageErrorMessage;
		const nextRelationshipsReady = relationshipsReady;
		untrack(() => {
			page.sync({
				summary: nextSummary,
				awaitedSummary: nextAwaitedSummary,
				relationshipsReady: nextRelationshipsReady,
				text: nextText,
				loadTask: nextLoadTask,
				applyOptimistic: nextApplyOptimistic,
				setPageErrorMessage: nextSetPageErrorMessage,
				announceMove: (message) => toast.success(message),
				announceMoveFailure: (message) => toast.error(message),
				announceSaveFailure: (message, reopen) => toast.error(message, { action: { label: nextText.task.reopenDraft, onClick: reopen } })
			});
		});
	});

	let openedFocusedTaskID = '';

	$effect(() => {
		const task = focusedTask;
		if (!task || task.id === openedFocusedTaskID) return;
		openedFocusedTaskID = task.id;
		untrack(() => page.openTask(task));
	});
</script>

{#snippet pendingNotice(label: string)}
	<span role="status" aria-busy="true" class="sr-only" data-task-pending>{label}</span>
{/snippet}

<div
	bind:clientWidth={taskContainerWidth}
	class={taskViewTab === 'board' ? '@container/task flex flex-col gap-4 pb-0 max-sm:pb-24' : '@container/task flex flex-col gap-4 pb-36 md:pb-16'}
>
	<Tabs.Root value={taskViewTab} onValueChange={(tab) => { if (isTaskViewTab(tab)) selectTab(tab); }} class="flex flex-col gap-4" data-task-results>
		<div class="flex flex-col gap-3 @max-[719px]/task:gap-2.5">
			<div class="flex flex-wrap items-center gap-2 @max-[719px]/task:gap-y-2.5">
				<ViewTabs
					tabs={taskViewTabs}
					value={taskViewTab}
					select={(tab) => { if (isTaskViewTab(tab)) selectTab(tab); }}
					class="@max-[719px]/task:order-2 @max-[719px]/task:flex @max-[719px]/task:w-full @max-[719px]/task:[&>button]:flex-auto"
				/>
				<div class="ml-auto flex items-center gap-2 @max-[719px]/task:order-1 @max-[719px]/task:ml-0 @max-[719px]/task:w-full @max-[719px]/task:gap-1.5">
					{#if taskViewTab === 'roadmap'}
						<TaskRoadmapWeekSelector
							class="@max-[719px]/task:mr-auto"
							triggerClass="@max-[719px]/task:-ml-1.5 @max-[719px]/task:h-9 @max-[719px]/task:border-transparent @max-[719px]/task:bg-transparent @max-[719px]/task:px-1.5 @max-[719px]/task:text-[15px] @max-[719px]/task:dark:bg-transparent @max-[719px]/task:hover:bg-accent"
							startISO={roadmapStartISO}
							{todayISO}
							dayCount={roadmapDayCount}
							selectWeekLabel={text.task.roadmap.selectWeek}
							currentWeekLabel={text.task.roadmap.currentWeek}
							onSelectWeek={(weekStartISO) => { selectRoadmapStart(weekStartISO); void roadmapView?.revealShownWindow(); }}
						/>
					{:else}
						<TaskWeekSelector
							class="@max-[719px]/task:mr-auto"
							triggerClass="@max-[719px]/task:-ml-1.5 @max-[719px]/task:h-9 @max-[719px]/task:border-transparent @max-[719px]/task:bg-transparent @max-[719px]/task:px-1.5 @max-[719px]/task:text-[15px] @max-[719px]/task:dark:bg-transparent @max-[719px]/task:hover:bg-accent"
							week={shownWeek}
							currentWeekStartISO={(summary ?? awaitedSummary)?.currentWeek?.startISO ?? ''}
							disabled={!canNavigateWeek}
							selectWeekLabel={text.selectWeekDate}
							currentWeekLabel={text.currentWeek}
							lastWeekLabel={text.lastWeek}
							previousWeekLabel={text.previousWeek}
							nextWeekLabel={text.nextWeek}
							weekOfMonthLabel={text.weekOfMonth}
							monthLocale={text.task.roadmap.dateLocale}
							onSelectWeek={selectWeek}
						/>
					{/if}
					{#if taskViewTab !== 'report'}
						<TaskFilters
							bind:isOpen={isFilterPanelOpen}
							bind:searchText={page.filters.searchText}
							bind:statusFilter={page.filters.statusFilter}
							bind:businessFilter={page.filters.businessFilter}
							bind:typeFilter={page.filters.typeFilter}
							participantFilterIDs={page.filters.participantFilterIDs}
							statusOptions={page.statusFilterOptions()}
							participantOptions={page.memberFilterOptions()}
							peopleReady={summary?.peopleReady ?? false}
							businessOptions={page.categoryFilterOptions()}
							typeOptions={page.typeFilterOptions()}
							hasBusinessFilter={page.definitions().categories.length > 0}
							text={text.filters}
							resetFilters={page.resetFilters}
							setParticipantFilterIDs={page.setParticipantFilterIDs}
						/>
					{/if}
					<TaskSettingsMenu text={text.settings} canInvite={isAdmin} disabled={!summary} {openDefinitions} {openInvitations} />
				</div>
			</div>
			{#if taskViewTab !== 'report'}
			<TaskFilterChips
				bind:searchText={page.filters.searchText}
				bind:statusFilter={page.filters.statusFilter}
				bind:businessFilter={page.filters.businessFilter}
				bind:typeFilter={page.filters.typeFilter}
				participantFilterIDs={page.filters.participantFilterIDs}
				isViewerKnown={page.isViewerKnown()}
				statusOptions={page.statusFilterOptions()}
				participantOptions={page.memberFilterOptions()}
				businessOptions={page.categoryFilterOptions()}
				typeOptions={page.typeFilterOptions()}
				text={text.filters}
				resetFilters={page.resetFilters}
				setParticipantFilterIDs={page.setParticipantFilterIDs}
				openFilters={() => { isFilterPanelOpen = true; }}
			/>
			{/if}
		</div>
		<Tabs.Content value="board">
			{#if isAwaitingWindow}{@render pendingNotice(text.loading)}{/if}
			{#if isWindowShown || isAwaitingWindow}
			<TaskBoard
				memberEmail={page.memberEmail}
				emptyLabel={page.tasks().length > 0 ? text.task.empty : text.task.noTasks}
				{showEmpty}
				isPending={isAwaitingWindow}
				tasks={isWindowShown ? page.filteredTasks() : []}
				allTasks={isWindowShown ? page.tasks() : []}
				serverChildProgress={summary?.childProgressByParent}
				boardText={text.task.board}
				etcLabel={text.task.etcLabel}
				statusLabel={page.statusLabel}
				openTask={page.openTask}
				createTask={(status) => { if (!isLoading) page.createTask(status); }}
				moveTask={page.moveTaskOnBoard}
				pendingTaskIDs={page.pendingTaskIDs()}
				canUpdateTask={isLoading ? () => false : page.canUpdateTask}
				weekStartISO={boardSummary?.week.startISO ?? ''}
				weekEndISO={boardSummary?.week.endISO ?? ''}
				participantScope={page.participantScope()}
				weekPosition={taskBoardWeekPosition(boardSummary)}
				businessColor={page.businessColor}
				taskTypeColor={page.taskTypeColor}
				childProgressLabel={text.task.relationships.progressLabel}
			/>
			{/if}
		</Tabs.Content>
		<Tabs.Content value="list" class="min-h-[36rem]">
			{#if isAwaitingWindow}{@render pendingNotice(text.loading)}{/if}
			{#if isWindowShown || isAwaitingWindow}
			<TaskListView
				emptyLabel={page.tasks().length > 0 ? text.task.empty : text.task.noTasks}
				{showEmpty}
				isPending={isAwaitingWindow}
				skeletonRowCount={isWindowShown ? 0 : listTasks.length > 0 ? 1 : 3}
				memberEmail={page.memberEmail}
				businessColor={page.businessColor}
				taskTypeColor={page.taskTypeColor}
				tasks={listTasks}
				{text}
				statusOptionsForTask={page.statusSelectOptions}
				pendingStatusTaskID={page.pendingStatusTaskID}
				statusLabel={page.statusLabel}
				updateTaskStatus={page.updateTaskStatus}
				openTask={page.openTask}
				canUpdateTask={isLoading ? () => false : page.canUpdateTask}
				focusedTaskID={focusedTask?.id ?? ''}
			/>
			{/if}
		</Tabs.Content>
		<Tabs.Content value="roadmap" class="min-h-[36rem]">
			{#if taskViewTab === 'roadmap' && (holdsRoadmapTasks || isAwaitingWindow)}
			<div aria-busy={!isWindowShown}>
			{#if isAwaitingWindow}{@render pendingNotice(text.task.roadmap.loading)}{/if}
			<TaskRoadmap
				bind:this={roadmapView}
				emptyLabel={page.tasks().length > 0 ? text.task.empty : text.task.noTasks}
				{showEmpty}
				isPending={!holdsRoadmapTasks}
				isAwaitingMore={isAwaitingWindow}
				tasks={roadmapTasks}
				allTasks={page.tasks()}
				serverChildProgress={summary?.childProgressByParent}
				startISO={roadmapStartISO}
				{todayISO}
				dayCount={roadmapDayCount}
				text={text.task}
				statusLabel={page.statusLabel}
				businessColor={page.businessColor}
				taskTypeColor={page.taskTypeColor}
				openTask={page.openTask}
				canUpdateTask={isLoading ? () => false : page.canUpdateTask}
				updateTaskDates={page.updateTaskDates}
				selectStart={selectRoadmapStart}
			/>
			</div>
			{/if}
		</Tabs.Content>
		<Tabs.Content value="report">
			{#if taskViewTab === 'report'}{@render report()}{/if}
		</Tabs.Content>
	</Tabs.Root>
</div>

<TaskChildCompletionDialog question={page.board.childCompletionQuestion} text={text.task.childCompletion} />

{#if page.editor.taskDraft === null}
	<TaskQuickAdd quickTask={page.quickTask} hasMembers={page.members().length > 0} text={text.task} />
{/if}

<TaskEditor
	businessColor={page.businessColor}
	taskTypeColor={page.taskTypeColor}
	tasks={relationshipTasks}
	currentMemberID={page.currentMemberID()}
	pendingRelationshipTaskIDs={page.relationships.pendingTaskIDs}
	memberEmail={page.memberEmail}
	bind:taskDraft={page.editor.taskDraft}
	bind:draftChildTaskIDs={page.editor.draftChildTaskIDs}
	relatedTasks={page.editor.relatedTasks}
	isStatusPending={page.pendingStatusTaskID !== '' && page.pendingStatusTaskID === page.editor.taskDraft?.id}
	changeTaskStatus={page.updateOpenTaskStatus}
	isEditingTask={page.editor.isEditingTask}
	isEditingLocked={isLoading}
	members={page.members()}
	categoryOptions={page.categoryOptions()}
	typeOptions={page.typeOptions()}
	sizeOptions={page.sizeOptions()}
	statusOptions={page.statusSelectOptions()}
	taskErrorMessage={page.editor.taskErrorMessage}
	isDeletingTask={page.editor.isDeletingTask}
	pageTitle={text.title}
	text={text.task}
	statusLabel={page.statusLabel}
	setParticipantIDs={page.setParticipantIDs}
	removeParticipantID={page.removeParticipantID}
	canRemoveParticipant={page.canRemoveParticipant}
	saveTask={page.saveTask}
	deleteTask={page.deleteTask}
	canUpdateTask={page.canUpdateTask}
	canDeleteTask={page.canDeleteTask}
	canManageTaskAssignment={page.canManageTaskAssignment}
	isOwnTask={page.editor.isOwnTask}
	startEditingTask={page.editor.startEditingTask}
	closeEditor={page.closeEditor}
	openRelatedTask={page.openTask}
	setTaskParent={page.setTaskParent}
	setTaskParents={page.setTaskParents}
	createChildTask={page.createChildTask}
	hasRelationshipData={relationshipHistory !== null}
	{relationshipsReady}
	relationshipsLoadingLabel={text.loadingHistory}
	relationshipsError={relationshipHistoryError}
	relationshipsRetryLabel={text.retryHistory}
	loadRelationships={loadRelationshipHistory}
/>
