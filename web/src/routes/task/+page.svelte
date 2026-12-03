<script lang="ts">
	import { pageActions } from '$lib/components/app-page-actions.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import TaskTabRow from './task-tab-row.svelte';
	import TaskInvitations from './task-invitations.svelte';
	import { taskBusinessColor } from './task-definition-colors';
	import TasksView from './tasks-view.svelte';
	import TaskContentSkeleton from './task-content-skeleton.svelte';
	import { taskWeeklySummaryOf, mergeTaskSummary, fetchTaskState, forgetTaskStateRead } from './task-api';
	import { taskWeekForCode } from '$lib/task/task-week-code';
	import { taskBoardState } from '$lib/task/task-state';
	import { ToolRefused } from '$lib/public-api-call';
	import { subscribeTaskWrites } from '$lib/task/task-live-refresh';
	import { supersededLoadIsNotAFailure, type TaskLoadOptions } from './task-load-tracker';
	import { createTaskReadSession, readCoversWrite, sameTaskReadContext, type TaskReadContext } from './task-read-session';
	import { rememberTask, forgetLastSeenTask, lastSeenTask } from './task-last-seen';
	import { OptimisticPatchStack, type OptimisticTaskHandle } from './task-persistence';
	import { markTaskSnapshotStale, taskSnapshotGeneration, subscribeTaskSnapshotInvalidation } from './task-snapshot-storage';
	import { storedRelationshipTasks } from './task-relationship-snapshot';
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
	let lastTaskQuery: string | undefined;
	let activeTab = $state('tasks');
	const taskDefinitionsEditorLoader = createLazyComponent(() => import('./task-definitions-editor.svelte'));
	const taskMembersViewLoader = createLazyComponent(() => import('./task-members-view.svelte'));
	const taskReportViewLoader = createLazyComponent(() => import('./task-report-view.svelte'));
	const taskReportModelLoader = createLazyModule(() => import('./task-report-sections-model'));

	let TaskDefinitionsEditor = $state.raw<Awaited<ReturnType<typeof taskDefinitionsEditorLoader.load>> | null>(
		taskDefinitionsEditorLoader.current() ?? null
	);
	let TaskMembersView = $state.raw<Awaited<ReturnType<typeof taskMembersViewLoader.load>> | null>(
		taskMembersViewLoader.current() ?? null
	);
	let TaskReportView = $state.raw<Awaited<ReturnType<typeof taskReportViewLoader.load>> | null>(
		taskReportViewLoader.current() ?? null
	);
	let createReportSections = $state.raw<typeof import('./task-report-sections-model').createTaskReportSections | null>(
		taskReportModelLoader.current()?.createTaskReportSections ?? null
	);
	let paneError = $state('');
	let pendingTaskID = $state('');
	let focusedTaskID = $state('');
	let isLoading = $state(true);
	let errorMessage = $state('');
	let cacheSavedAt = $state(0);
	let isRefreshing = $state(false);
	let isHistoryLoading = $state(false);
	let historyError = $state('');
	let relationshipSnapshotTasks = $state<Task[] | null>(null);
	type PendingTaskRead = TaskReadContext & { promise: Promise<boolean> };
	let fullRequest: PendingTaskRead | null = null;
	let boardRequest: PendingTaskRead | null = null;
	let historyAfterPeople: PendingTaskRead | null = null;
	let stateReadGeneration = $state(-1);
	let isStateFresh = $derived(stateReadGeneration === taskSnapshotGeneration() && !cacheSavedAt);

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

	$effect(() => {
		const taskRead = data.taskRead;
		const taskBoardRead = data.taskBoardRead;
		const scope = data.taskScope;
		const week = data.taskWeek?.code ?? '';
		const cached = data.lastTask;
		const readGeneration = data.taskReadGeneration;
		let restoreFrame = 0;
		untrack(() => {
			const scopeChanged = taskScope !== scope;
			const requestedWeek = page.url.searchParams.get('week') ?? '';
			const shownWeek = scopeChanged || !selectedWeek ? week : taskWeekForCode(requestedWeek || selectedWeek, new Date()).code;
			if (scopeChanged) {
				taskScope = scope;
				focusedTaskID = '';
				activeTab = 'tasks';
				optimisticPatches.clear();
				taskState = null;
				summary = null;
				cacheSavedAt = 0;
				relationshipSnapshotTasks = null;
				fullRequest = null;
				historyError = '';
				paneError = '';
				pendingTaskID = page.url.searchParams.get('task') ?? '';
			}
			selectedWeek = shownWeek;
			readSession.select(scope, shownWeek);
			fullRequest = null;
			boardRequest = null;
			historyAfterPeople = null;
			isHistoryLoading = false;
			if (taskRead && readGeneration !== undefined) {
				if (readSession.needsFullHistory()) {
					stateReadGeneration = -1;
					void ensureFullState();
				} else if (shownWeek !== week) {
					void loadTask(shownWeek, { reloadState: false });
				} else {
					const promise = applyTaskRead(taskRead, scope, readGeneration, week, false, {}, taskBoardRead);
					const request = { scope, generation: readGeneration, week, promise };
					boardRequest = request;
					void promise.finally(() => { if (boardRequest === request) boardRequest = null; });
				}
			}
			if (!summary && shownWeek === week && cached?.state && cached.summary) restoreFrame = requestAnimationFrame(() => {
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
		const stopFollowingInvalidation = subscribeTaskSnapshotInvalidation(() => { stateReadGeneration = -1; relationshipSnapshotTasks = null; });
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
		const weekChanged = selectedWeek !== shown.code;
		selectedWeek = shown.code;
		replaceWeekQuery(shown.code);
		readSession.select(taskScope, selectedWeek);
		if (weekChanged) {
			fullRequest = null;
			boardRequest = null;
			historyAfterPeople = null;
			isHistoryLoading = false;
		}
		if (options.reloadState === false && taskState?.completeness === 'full' && stateReadGeneration === taskSnapshotGeneration() && !cacheSavedAt) {
			applyTaskState(taskState);
			return true;
		}
		if (options.reloadState === false) {
			const cached = lastSeenTask(taskScope, shown.startISO);
			if (cached.state) {
				const effective = optimisticPatches.setBase(cached.state) ?? cached.state;
				taskState = effective;
				summary = effective === cached.state && cached.summary && cached.summary.week.code === shown.code
					? cached.summary
					: mergeTaskSummary(effective, taskWeeklySummaryOf(effective, shown.code));
				cacheSavedAt = cached.savedAt ?? Date.now();
				isLoading = false;
			}
		}
		if (options.reloadState !== false) {
			forgetTaskStateRead(taskScope);
			markTaskSnapshotStale();
			fullRequest = null;
			boardRequest = null;
			historyAfterPeople = null;
		}
		if (readSession.needsFullHistory()) return ensureFullState();
		const generation = taskSnapshotGeneration();
		const reading = readTask(taskScope, shown.startISO);
		const preview = data.taskViewer ? taskBoardState(taskScope, data.taskViewer, shown.startISO).catch(() => null) : null;
		const promise = applyTaskRead(reading, taskScope, generation, shown.code, false, options, preview);
		const request = { scope: taskScope, generation, week: shown.code, promise };
		boardRequest = request;
		void promise.finally(() => { if (boardRequest === request) boardRequest = null; });
		return promise;
	}

	function readTask(scope: string, boardWeek?: string) {
		return fetchTaskState(scope, boardWeek).then(
			state => ({ state, error: '', denied: false }),
			(error: unknown) => ({ state: null, error: error instanceof Error ? error.message : String(error), denied: error instanceof ToolRefused && (error.status === 401 || error.status === 403) })
		);
	}

	function ensureFullState(): Promise<boolean> {
		readSession.requireFullHistory();
		if (taskState?.completeness === 'full' && stateReadGeneration === taskSnapshotGeneration() && !cacheSavedAt) return Promise.resolve(true);
		if (taskState?.completeness !== 'full') relationshipSnapshotTasks = storedRelationshipTasks(taskScope);
		const generation = taskSnapshotGeneration();
		const context = { scope: taskScope, generation, week: selectedWeek };
		if (boardRequest && sameTaskReadContext(boardRequest, context) && !taskState?.peopleReady) {
			if (historyAfterPeople && sameTaskReadContext(historyAfterPeople, context)) return historyAfterPeople.promise;
			const scope = taskScope;
			const week = selectedWeek;
			isHistoryLoading = true;
			const promise = boardRequest.promise.then(ready => {
				if (isDisposed || scope !== taskScope || week !== selectedWeek || generation !== taskSnapshotGeneration()) return false;
				if (!ready) { historyError = errorMessage || text.loadError; return false; }
				return ensureFullState();
			});
			const request = { scope, generation, week, promise };
			historyAfterPeople = request;
			void promise.finally(() => { if (historyAfterPeople === request) historyAfterPeople = null; });
			return promise;
		}
		if (fullRequest && sameTaskReadContext(fullRequest, context)) return fullRequest.promise;
		const promise = applyTaskRead(readTask(taskScope), taskScope, generation, selectedWeek, true, { preserveActiveTabOnError: true });
		const request = { scope: taskScope, generation, week: selectedWeek, promise };
		fullRequest = request;
		void promise.finally(() => { if (fullRequest === request) fullRequest = null; });
		return promise;
	}

	async function applyTaskRead(taskRead: NonNullable<typeof data.taskRead>, scope: string, readGeneration: number, week: string, full: boolean, options: TaskLoadOptions = {}, taskBoardRead: typeof data.taskBoardRead = null): Promise<boolean> {
		const ticket = readSession.start(readGeneration);
		let settled = false;
		const isCurrent = () => !isDisposed && readSession.isCurrent(ticket, taskSnapshotGeneration()) && scope === taskScope && week === selectedWeek;
		isLoading = !taskState || (!full && summary?.week.code !== week);
		isHistoryLoading = full;
		isRefreshing = true;
		errorMessage = '';
		if (full) historyError = '';
		if (taskBoardRead) void taskBoardRead.then(board => {
			if (!board || settled || !isCurrent()) return;
			stateReadGeneration = readGeneration;
			cacheSavedAt = 0;
			applyTaskState(board);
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
				errorMessage = loaded.error || text.loadError;
				if (full) historyError = errorMessage;
				return false;
			}
			if (!loaded.state && !taskState) summary = null;
			if (!loaded.state) throw new Error(loaded.error || text.loadError);
			stateReadGeneration = readGeneration;
			applyTaskState(loaded.state, true);
			return true;
		} catch (error) {
			if (!isCurrent()) return supersededLoadIsNotAFailure;
			const message = error instanceof Error ? error.message : text.loadError;
			if (full) historyError = message;
			else errorMessage = message;
			if (!taskState) summary = null;
			if (!options.preserveActiveTabOnError) activeTab = 'tasks';
			return false;
		} finally {
			settled = true;
			if (readSession.owns(ticket)) { isLoading = false; isRefreshing = false; isHistoryLoading = false; }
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
		if (!pendingTaskID || !taskState || !summary || cacheSavedAt || stateReadGeneration !== taskSnapshotGeneration()) return;
		const task = summary.tasks.find((candidate) => candidate.id === pendingTaskID);
		if (!task && taskState.completeness !== 'full') {
			if (!historyError) void ensureFullState();
			return;
		}
		pendingTaskID = '';
		if (!task) return;
		focusedTaskID = task.id;
		activeTab = 'tasks';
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
		loadTask(week, { reloadState: false });
	}

	function selectTab(tab: string) {
		activeTab = tab;
		paneError = '';
		if (tab === 'report' || tab === 'members') void ensureFullState();
		const scope = taskScope;
		void loadPane(tab).catch(error => { if (scope === taskScope && activeTab === tab) paneError = error instanceof Error ? error.message : text.loadError; });
	}

	async function loadPane(tab: string): Promise<void> {
		if (tab === 'report' && (!TaskReportView || !createReportSections)) {
			const [view, model] = await Promise.all([taskReportViewLoader.load(), taskReportModelLoader.load()]);
			createReportSections = model.createTaskReportSections;
			TaskReportView = view;
		}
		if (tab === 'members' && !TaskMembersView) TaskMembersView = await taskMembersViewLoader.load();
		if (tab === 'definitions' && !TaskDefinitionsEditor) TaskDefinitionsEditor = await taskDefinitionsEditorLoader.load();
	}

	function refreshAfterTaskWrite(heardGeneration: number): void {
		const reads = [stateReadGeneration, boardRequest?.generation ?? -1, fullRequest?.generation ?? -1];
		if (reads.some((read) => readCoversWrite(read, heardGeneration, taskSnapshotGeneration()))) return;
		void refreshCurrentWeek();
	}

	function refreshCurrentWeek() {
		return loadTask(selectedWeek || currentWeek(), { reloadState: true });
	}

	$effect(() => pageActions.setRefresh(async () => { await refreshCurrentWeek(); }));


</script>

<svelte:head>
	<title>{text.pageTitle}</title>
</svelte:head>

<main data-task-ready={!isLoading && !errorMessage && isStateFresh} data-task-progress={isLoading ? summary ? 'tasks' : 'skeleton' : cacheSavedAt ? 'snapshot' : 'ready'} class="min-h-screen min-w-0 flex-1 bg-background text-foreground">
	<div class="flex w-full min-w-0 flex-col gap-6 px-4 py-6 max-sm:gap-4 max-sm:py-4 md:px-8">
		{#if errorMessage}
			<div class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
				{errorMessage}
			</div>
		{/if}

		<div class="flex items-end justify-between gap-3">
			<TaskTabRow activeTab={activeTab} labels={text.tabs} disabled={!summary} onSelectTab={selectTab} />
			{#if summary?.isAdmin}<TaskInvitations businesses={definitions().categories} businessColor={(business) => taskBusinessColor(business, definitions())} />{/if}
		</div>
		{#if pendingTaskID && historyError}
			<p role="status" class="text-sm text-destructive">{historyError}</p>
			<button class="text-left text-sm underline" onclick={ensureFullState}>{text.retryHistory}</button>
		{/if}

		{#key data.taskScope}
		<div class={activeTab === 'tasks' ? 'flex flex-col gap-6' : 'hidden'}>
			<TasksView
				{summary}
				shownWeek={selectedWeek ? taskWeekForCode(selectedWeek, new Date()) : summary?.week}
				canNavigateWeek={Boolean(summary) && !cacheSavedAt}
				{focusedTaskID}
				{text}
				isLoading={isLoading || !isStateFresh}
				isPendingRead={isLoading || isRefreshing || isHistoryLoading}
				loadError={errorMessage}
				{ensureFullState}
				{relationshipSnapshotTasks}
				{isHistoryLoading}
				{historyError}
				{loadTask}
				{selectWeek}
				applyOptimistic={applyOptimisticTaskChange}
				setPageErrorMessage={(message) => {
					errorMessage = message;
				}}
			/>
		</div>
		<div class={activeTab === 'report' ? '' : 'hidden'}>
			{#if TaskReportView && sections && summary?.completeness === 'full' && summary.week.code === selectedWeek}
				<div aria-busy={isRefreshing || isHistoryLoading}>
					<TaskReportView {sections} {summary} text={text.report} showEmpty={isStateFresh && !isLoading && !isRefreshing && !isHistoryLoading && !errorMessage && !historyError} />
				</div>
			{/if}
			{#if activeTab === 'report'}
				{#if paneError || historyError}<p role="alert" class="text-sm text-destructive">{paneError || historyError}</p><button class="mt-2 text-sm underline" onclick={() => selectTab('report')}>{text.retryHistory}</button>
				{:else if !TaskReportView || summary?.completeness !== 'full' || summary.week.code !== selectedWeek}<TaskContentSkeleton variant="report" label={text.loadingHistory} {text} />{/if}
			{/if}
		</div>
		<div class={activeTab === 'definitions' ? '' : 'hidden'}>
			{#if TaskDefinitionsEditor}
			<TaskDefinitionsEditor
				{summary}
				isFresh={isStateFresh && !isLoading}
				loadError={errorMessage || text.loadError}
				text={text.definitions}
				{loadTask}
			/>
			{:else if activeTab === 'definitions'}
				{#if paneError}<p role="alert" class="text-sm text-destructive">{paneError}</p><button class="mt-2 text-sm underline" onclick={() => selectTab('definitions')}>{text.retryHistory}</button>
				{:else}<TaskContentSkeleton variant="definitions" label={text.loading} {text} />{/if}
			{/if}
		</div>
		<div class={activeTab === 'members' ? '' : 'hidden'}>
			{#if TaskMembersView && summary?.completeness === 'full' && summary.week.code === selectedWeek}
				<div aria-busy={isRefreshing || isHistoryLoading}>
					<TaskMembersView members={members()} text={text.members} isLoading={isLoading || isRefreshing || isHistoryLoading} hasLoadError={Boolean(errorMessage || historyError)} />
				</div>
			{/if}
			{#if activeTab === 'members'}
				{#if paneError || historyError}<p role="alert" class="text-sm text-destructive">{paneError || historyError}</p><button class="mt-2 text-sm underline" onclick={() => selectTab('members')}>{text.retryHistory}</button>
				{:else if !TaskMembersView || summary?.completeness !== 'full' || summary.week.code !== selectedWeek}<TaskContentSkeleton variant="members" label={text.loadingHistory} {text} />{/if}
			{/if}
		</div>
		{/key}
	</div>
</main>
