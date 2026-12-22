<script lang="ts">
	import { localDateKey } from '$lib/local-day';
	import { pageActions } from '$lib/components/app-page-actions.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import * as Sheet from '$lib/components/ui/sheet';
	import TaskInvitations from './task-invitations.svelte';
	import { taskBusinessColor } from './task-definition-colors';
	import TasksView from './tasks-view.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { taskTeamDistance } from './report/task-report-distance';
	import TaskReportFrame from './task-report-frame.svelte';
	import { awaitedTaskSummary, taskWeeklySummaryOf, mergeTaskSummary, fetchTaskState, forgetTaskStateRead } from './task-api';
	import { taskWeekForCode } from '$lib/task/task-week-code';
	import { taskByID, taskHistory, taskStatePreview } from '$lib/task/task-state';
	import { taskWindowKey, type TaskWindow } from '$lib/task/task-window';
	import { ToolRefused } from '$lib/public-api-call';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import NoticeStrip from '$lib/components/notice-strip.svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { subscribeTaskWrites } from '$lib/task/task-live-refresh';
	import { supersededLoadIsNotAFailure, type TaskLoadOptions } from './task-load-tracker';
	import { createTaskReadSession, readCoversWrite, type TaskReadContext } from './task-read-session';
	import { rememberTask, forgetLastSeenTask, lastSeenTask } from './task-last-seen';
	import { OptimisticPatchStack, type OptimisticTaskHandle } from './task-persistence';
	import { markTaskSnapshotStale, taskSnapshotGeneration, subscribeTaskSnapshotInvalidation } from './task-snapshot-storage';
	import { rememberedTaskView, rememberTaskView, type TaskViewTab } from './task-view-memory';
	import { taskViewWindow } from './task-view-window';
	import type { Task, TaskState, TaskSummary } from './task-types';
	import { createLazyComponent, createLazyModule } from '$lib/lazy';
	import { taskText } from './text';

	let { data } = $props();
	let summary = $state<TaskSummary | null>(null);
	let taskState = $state<TaskState | null>(null);
	const optimisticPatches = new OptimisticPatchStack<TaskState>();
	let taskScope = untrack(() => data.taskScope);
	let isDisposed = false;
	let selectedWeek = $state('');
	const rememberedView = rememberedTaskView(localDateKey(new Date()));
	let taskViewTab = $state<TaskViewTab>(rememberedView.tab);
	let roadmapStartISO = $state(rememberedView.roadmapStartISO);
	let wantedWindowKey = $state('');
	let lastTaskQuery: string | undefined;
	let isDefinitionsOpen = $state(false);
	let isInvitationsOpen = $state(false);
	const taskDefinitionsEditorLoader = createLazyComponent(() => import('./task-definitions-editor.svelte'));
	const taskReportViewLoader = createLazyComponent(() => import('./task-report-view.svelte'));
	const taskReportModelLoader = createLazyModule(() => import('./task-report-sections-model'));

	let TaskDefinitionsEditor = $state.raw<Awaited<ReturnType<typeof taskDefinitionsEditorLoader.load>> | null>(
		taskDefinitionsEditorLoader.current() ?? null
	);
	let TaskReportView = $state.raw<Awaited<ReturnType<typeof taskReportViewLoader.load>> | null>(
		taskReportViewLoader.current() ?? null
	);
	let createReportSections = $state.raw<typeof import('./task-report-sections-model').createTaskReportSections | null>(
		taskReportModelLoader.current()?.createTaskReportSections ?? null
	);
	let paneError = $state('');
	let definitionsError = $state('');
	let pendingTaskID = $state('');
	let focusedTask = $state<Task | null>(null);
	let isLoading = $state(true);
	let errorMessage = $state('');
	let cacheSavedAt = $state(0);
	let isRefreshing = $state(false);
	let stateGeneration = $state(taskSnapshotGeneration());
	let relationshipHistory = $state<Task[] | null>(null);
	let relationshipHistoryGeneration = $state(-1);
	let relationshipHistoryError = $state('');
	let isRelationshipHistoryLoading = $state(false);
	let isRelationshipHistoryReady = $derived(relationshipHistory !== null && relationshipHistoryGeneration === stateGeneration && !isRelationshipHistoryLoading);
	let relationshipHistoryRead: Promise<boolean> | null = null;
	type PendingTaskRead = TaskReadContext & { promise: Promise<boolean> };
	let windowRequest: PendingTaskRead | null = null;
	let stateReadGeneration = $state(-1);
	let isStateFresh = $derived(stateReadGeneration === taskSnapshotGeneration() && !cacheSavedAt);
	let isWindowShown = $derived(summary !== null && taskWindowKey(summary.window) === wantedWindowKey);
	let awaitedSummary = $derived(data.taskViewer ? awaitedTaskSummary(data.taskViewer, windowOfWeek(selectedWeek), selectedWeek) : null);

	const knownSummary = $derived(summary ?? awaitedSummary);
	const hasWeeklyDistance = $derived(
		knownSummary?.tasks.some((task) => task.weekCode === selectedWeek && taskTeamDistance(task, knownSummary.definitions) > 0) ?? false
	);

	const currentWeek = () => summary?.week.code ?? '';
	const members = () => summary?.members ?? [];
	const tasks = () => summary?.tasks ?? [];
	const weeklyTasks = () => summary?.weeklyTasks ?? tasks();
	const definitions = () =>
		summary?.definitions ?? {
			categories: [],
			types: [],
			sizes: []
		};
	const text = createPageText(taskText);
	const reportSections = () => summary && createReportSections ? createReportSections({
		metrics: summary.metrics,
		text,
		summary,
		tasks: weeklyTasks(),
		members: members(),
		definitions: definitions()
	}) : null;
	let sections = $derived(reportSections());
	const readSession = createTaskReadSession();

	function windowOfWeek(weekCode: string): TaskWindow {
		return taskViewWindow({ tab: taskViewTab, week: taskWeekForCode(weekCode, new Date()), roadmapStartISO });
	}

	$effect(() => {
		const taskRead = data.taskRead;
		const taskPreviewRead = data.taskPreviewRead;
		const scope = data.taskScope;
		const week = data.taskWeek?.code ?? '';
		const preloadedWindowKey = data.taskWindowKey ?? '';
		const cached = data.lastTask;
		const readGeneration = data.taskReadGeneration;
		let restoreFrame = 0;
		untrack(() => {
			const scopeChanged = taskScope !== scope;
			const requestedWeek = page.url.searchParams.get('week') ?? '';
			const shownWeek = scopeChanged || !selectedWeek ? week : taskWeekForCode(requestedWeek || selectedWeek, new Date()).code;
			if (scopeChanged) {
				taskScope = scope;
				focusedTask = null;
				optimisticPatches.clear();
				taskState = null;
				summary = null;
				cacheSavedAt = 0;
				relationshipHistory = null;
				paneError = '';
				definitionsError = '';
				pendingTaskID = page.url.searchParams.get('task') ?? '';
			}
			selectedWeek = shownWeek;
			wantedWindowKey = taskWindowKey(windowOfWeek(shownWeek));
			readSession.select(scope, wantedWindowKey);
			windowRequest = null;
			if (taskRead && readGeneration !== undefined) {
				if (wantedWindowKey !== preloadedWindowKey) {
					void loadTask(shownWeek, { reloadState: false });
				} else {
					const promise = applyTaskRead(taskRead, scope, readGeneration, wantedWindowKey, {}, taskPreviewRead);
					const request = { scope, generation: readGeneration, windowKey: wantedWindowKey, promise };
					windowRequest = request;
					void promise.finally(() => { if (windowRequest === request) windowRequest = null; });
				}
			}
			if (!summary && wantedWindowKey === preloadedWindowKey && cached?.state && cached.summary) restoreFrame = requestAnimationFrame(() => {
				if (isDisposed || summary || taskState || scope !== taskScope || readGeneration !== taskSnapshotGeneration()) return;
				taskState = optimisticPatches.setBase(cached.state, { clearAll: true });
				summary = cached.summary;
				cacheSavedAt = cached.savedAt ?? 0;
				isLoading = false;
			});
		});
		return () => { cancelAnimationFrame(restoreFrame); readSession.invalidate(); };
	});

	$effect(() => {
		const week = page.url.searchParams.get('week') ?? '';
		const requestedTaskID = page.url.searchParams.get('task') ?? '';
		untrack(() => {
			if (lastTaskQuery !== requestedTaskID) {
				pendingTaskID = requestedTaskID;
				lastTaskQuery = requestedTaskID;
				openPendingTask();
			}
			if (week && taskWeekForCode(week, new Date()).code !== selectedWeek) void loadTask(week, { reloadState: false });
		});
	});

	onMount(() => {
		const stopFollowingInvalidation = subscribeTaskSnapshotInvalidation(() => {
			stateReadGeneration = -1;
			stateGeneration = taskSnapshotGeneration();
			if (relationshipHistory) void loadRelationshipHistory();
		});
		const stopFollowingTaskWrites = subscribeTaskWrites(refreshAfterTaskWrite);
		return () => {
			isDisposed = true;
			readSession.invalidate();
			stopFollowingTaskWrites();
			stopFollowingInvalidation();
		};
	});

	async function loadTask(week: string, options: TaskLoadOptions = {}): Promise<boolean> {
		const shown = taskWeekForCode(week, new Date());
		const window = windowOfWeek(shown.code);
		const windowKey = taskWindowKey(window);
		if (wantedWindowKey !== windowKey) windowRequest = null;
		selectedWeek = shown.code;
		wantedWindowKey = windowKey;
		replaceWeekQuery(shown.code);
		readSession.select(taskScope, windowKey);
		if (options.reloadState === false) {
			const cached = lastSeenTask(taskScope, window);
			if (cached.state) {
				const effective = optimisticPatches.setBase(cached.state) ?? cached.state;
				taskState = effective;
				summary = effective === cached.state && cached.summary && cached.summary.week.code === shown.code
					? cached.summary
					: mergeTaskSummary(effective, taskWeeklySummaryOf(effective, shown.code));
				cacheSavedAt = cached.savedAt ?? Date.now();
				isLoading = false;
			}
		} else {
			forgetTaskStateRead(taskScope);
			markTaskSnapshotStale();
			windowRequest = null;
		}
		const generation = taskSnapshotGeneration();
		const reading = readTask(taskScope, window);
		const preview = data.taskViewer ? taskStatePreview(taskScope, data.taskViewer, window).catch(() => null) : null;
		const promise = applyTaskRead(reading, taskScope, generation, windowKey, options, preview);
		const request = { scope: taskScope, generation, windowKey, promise };
		windowRequest = request;
		void promise.finally(() => { if (windowRequest === request) windowRequest = null; });
		return promise;
	}

	function loadFailure(reason: string, error: unknown): string {
		return userFacingFailure(reason, error, { failed: text.loadError });
	}

	function readTask(scope: string, window: TaskWindow) {
		return fetchTaskState(scope, window).then(
			state => ({ state, error: null, denied: false }),
			(error: unknown) => ({ state: null, error, denied: error instanceof ToolRefused && (error.status === 401 || error.status === 403) })
		);
	}

	function loadRelationshipHistory(): Promise<boolean> {
		if (relationshipHistoryRead) return relationshipHistoryRead;
		isRelationshipHistoryLoading = true;
		relationshipHistoryError = '';
		const reading = readRelationshipHistory(taskScope).finally(() => {
			relationshipHistoryRead = null;
			isRelationshipHistoryLoading = false;
		});
		relationshipHistoryRead = reading;
		return reading;
	}

	async function readRelationshipHistory(scope: string): Promise<boolean> {
		const generation = taskSnapshotGeneration();
		try {
			const history = await taskHistory();
			if (scope !== taskScope) return false;
			if (generation !== taskSnapshotGeneration()) return readRelationshipHistory(scope);
			relationshipHistory = history;
			relationshipHistoryGeneration = generation;
			return true;
		} catch (error) {
			if (scope !== taskScope) return false;
			if (generation !== taskSnapshotGeneration()) return readRelationshipHistory(scope);
			relationshipHistoryError = loadFailure('task relationship history load failed', error);
			return false;
		}
	}

	async function applyTaskRead(taskRead: NonNullable<typeof data.taskRead>, scope: string, readGeneration: number, windowKey: string, options: TaskLoadOptions = {}, taskPreviewRead: typeof data.taskPreviewRead = null): Promise<boolean> {
		const ticket = readSession.start(readGeneration);
		let settled = false;
		const isCurrent = () => !isDisposed && readSession.isCurrent(ticket, taskSnapshotGeneration()) && scope === taskScope && windowKey === wantedWindowKey;
		isLoading = !taskState || taskWindowKey(taskState.window) !== windowKey;
		isRefreshing = true;
		errorMessage = '';
		if (taskPreviewRead) void taskPreviewRead.then(preview => {
			if (!preview || settled || !isCurrent()) return;
			stateReadGeneration = readGeneration;
			cacheSavedAt = 0;
			applyTaskState(preview);
			isLoading = false;
		});
		try {
			const loaded = await taskRead;
			settled = true;
			if (!isCurrent()) return supersededLoadIsNotAFailure;
			if (loaded.denied) {
				forgetLastSeenTask(scope);
				optimisticPatches.clear();
				taskState = null;
				summary = null;
				cacheSavedAt = 0;
				stateReadGeneration = -1;
				errorMessage = loadFailure('task read denied', loaded.error);
				return false;
			}
			if (!loaded.state && !taskState) summary = null;
			if (!loaded.state) throw loaded.error;
			stateReadGeneration = readGeneration;
			applyTaskState(loaded.state, true);
			return true;
		} catch (error) {
			if (!isCurrent()) return supersededLoadIsNotAFailure;
			errorMessage = loadFailure('task read failed', error);
			if (!taskState) summary = null;
			return false;
		} finally {
			settled = true;
			if (readSession.owns(ticket)) { isLoading = false; isRefreshing = false; }
		}
	}

	function applyTaskState(nextState: TaskState, fresh = false): void {
		const effectiveState = optimisticPatches.setBase(nextState, {
			clearSettled: fresh,
			readGeneration: stateReadGeneration
		}) ?? nextState;
		taskState = effectiveState;
		summary = mergeTaskSummary(effectiveState, taskWeeklySummaryOf(effectiveState, selectedWeek));
		if (fresh) {
			const persistedSummary = effectiveState === nextState
				? summary
				: mergeTaskSummary(nextState, taskWeeklySummaryOf(nextState, selectedWeek));
			rememberTask(nextState, persistedSummary, taskScope, stateReadGeneration);
			cacheSavedAt = 0;
		}
		openPendingTask();
		if (summary.week.code) replaceWeekQuery(summary.week.code);
	}

	function openPendingTask() {
		if (!pendingTaskID || !summary || cacheSavedAt || stateReadGeneration !== taskSnapshotGeneration()) return;
		const taskID = pendingTaskID;
		const scope = taskScope;
		pendingTaskID = '';
		const shownTask = summary.tasks.find((candidate) => candidate.id === taskID);
		if (shownTask) {
			focusedTask = shownTask;
			return;
		}
		void taskByID(taskID).then(
			(task) => { if (scope === taskScope) focusedTask = task; },
			(error: unknown) => { if (scope === taskScope) errorMessage = loadFailure('task detail load failed', error); }
		);
	}

	function replaceWeekQuery(week: string) {
		const url = new URL(location.href);
		url.searchParams.set('week', week);
		replaceState(url, {});
	}

	function applyOptimisticTaskChange(transform: (tasks: Task[]) => Task[]): OptimisticTaskHandle {
		if (!taskState) return { rollback: () => {}, settle: () => {} };
		return optimisticPatches.add(
			(state) => ({ ...state, tasks: transform(state.tasks) }),
			(nextState) => {
				taskState = nextState;
				summary = mergeTaskSummary(nextState, taskWeeklySummaryOf(nextState, selectedWeek));
			},
			taskSnapshotGeneration
		);
	}

	function selectWeek(week: string) {
		void loadTask(week, { reloadState: false });
	}

	function selectTab(tab: TaskViewTab) {
		taskViewTab = tab;
		rememberTaskView({ tab });
		if (tab === 'report') selectReport();
		void loadTask(selectedWeek || currentWeek(), { reloadState: false });
	}

	function selectRoadmapStart(startISO: string) {
		roadmapStartISO = startISO;
		rememberTaskView({ roadmapStartISO: startISO });
		void loadTask(selectedWeek || currentWeek(), { reloadState: false });
	}

	function selectReport() {
		paneError = '';
		const scope = taskScope;
		void loadReport().catch(error => { if (scope === taskScope) paneError = loadFailure('task report load failed', error); });
	}

	async function loadReport(): Promise<void> {
		if (TaskReportView && createReportSections) return;
		const [view, model] = await Promise.all([taskReportViewLoader.load(), taskReportModelLoader.load()]);
		createReportSections = model.createTaskReportSections;
		TaskReportView = view;
	}

	function openDefinitions() {
		isDefinitionsOpen = true;
		definitionsError = '';
		if (!TaskDefinitionsEditor) void taskDefinitionsEditorLoader.load().then(editor => { TaskDefinitionsEditor = editor; }, error => { definitionsError = loadFailure('task definitions load failed', error); });
	}

	function refreshAfterTaskWrite(heardGeneration: number): void {
		const reads = [stateReadGeneration, windowRequest?.generation ?? -1];
		if (reads.some((read) => readCoversWrite(read, heardGeneration, taskSnapshotGeneration()))) return;
		void refreshCurrentWeek();
	}

	function refreshCurrentWeek() {
		return loadTask(selectedWeek || currentWeek(), { reloadState: true });
	}

	if (rememberedView.tab === 'report') selectReport();

	$effect(() => pageActions.setRefresh(async () => { await refreshCurrentWeek(); }));
</script>

<svelte:head>
	<title>{text.pageTitle}</title>
</svelte:head>

<main data-task-ready={!isLoading && !errorMessage && isStateFresh} data-task-progress={isLoading ? summary ? 'tasks' : 'skeleton' : cacheSavedAt ? 'snapshot' : 'ready'} class="min-w-0 flex-1 bg-background text-foreground">
	<div class="flex w-full min-w-0 flex-col gap-6 px-3 py-6 [--task-board-gutter:0.75rem] max-sm:gap-4 max-sm:pt-2.5 max-sm:pb-4">
		{#if errorMessage}
			<PageNotice icon={TriangleAlertIcon} title={errorMessage} />
		{/if}

		{#key data.taskScope}
		<div class="flex flex-col gap-6">
			<TasksView
				{report}
				{taskViewTab}
				{roadmapStartISO}
				{selectTab}
				{selectRoadmapStart}
				{isWindowShown}
				isAdmin={summary?.isAdmin ?? false}
				{openDefinitions}
				openInvitations={() => { isInvitationsOpen = true; }}
				{summary}
				{awaitedSummary}
				shownWeek={selectedWeek ? taskWeekForCode(selectedWeek, new Date()) : summary?.week}
				canNavigateWeek={Boolean(summary) && !cacheSavedAt}
				{focusedTask}
				{text}
				isLoading={isLoading || !isStateFresh}
				isPendingRead={isLoading || isRefreshing}
				loadError={errorMessage}
				{relationshipHistory}
				{isRelationshipHistoryReady}
				{relationshipHistoryError}
				{loadRelationshipHistory}
				{loadTask}
				{selectWeek}
				applyOptimistic={applyOptimisticTaskChange}
				setPageErrorMessage={(message) => {
					errorMessage = message;
				}}
			/>
		</div>
		{/key}
	</div>
</main>

{#snippet report()}
	{#if TaskReportView && sections && isWindowShown}
		<div aria-busy={isRefreshing}>
			<TaskReportView {sections} {summary} text={text.report} isAwaitingPeople={isRefreshing && !summary?.peopleReady} showEmpty={isStateFresh && !isLoading && !errorMessage} />
		</div>
	{/if}
	{#if paneError}
		<PageNotice icon={TriangleAlertIcon} title={paneError} action={{ run: selectReport }} />
	{:else if !errorMessage && (!TaskReportView || !isWindowShown)}<TaskReportFrame label={text.loading} text={text.report} members={knownSummary?.members ?? []} arePeopleKnown={knownSummary?.peopleReady ?? false} {hasWeeklyDistance} />{/if}
{/snippet}

<Sheet.Root bind:open={isDefinitionsOpen}>
	<Sheet.Content class="w-full gap-0 overflow-y-auto sm:max-w-3xl">
		{#if definitionsError && !TaskDefinitionsEditor}
			<NoticeStrip icon={TriangleAlertIcon} title={definitionsError} />
		{/if}
		<Sheet.Header class="border-b">
			<Sheet.Title>{text.settings.definitions}</Sheet.Title>
		</Sheet.Header>
		<div class="p-4">
			{#if TaskDefinitionsEditor}
				<TaskDefinitionsEditor
					{summary}
					isFresh={isStateFresh && !isLoading}
					loadError={errorMessage || text.loadError}
					text={text.definitions}
					{loadTask}
				/>
			{:else if !definitionsError}
				<span role="status" aria-busy="true" class="sr-only">{text.loading}</span>
				<div class="grid gap-3" aria-hidden="true">
					<Skeleton class="h-5 w-24" />
					<Skeleton class="h-4 w-2/3" />
				</div>
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>

{#if summary?.isAdmin}
	<TaskInvitations bind:isOpen={isInvitationsOpen} businesses={definitions().categories} businessColor={(business) => taskBusinessColor(business, definitions())} />
{/if}
