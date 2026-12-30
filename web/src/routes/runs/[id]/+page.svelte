<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { page } from '$app/state';
	import { taskListPathOf } from '$lib/app-shell';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { Button } from '$lib/components/ui/button';
	import { CopyButton } from '$lib/components/ui/copy-button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { isRunsAccessDenied } from '../runs-read-error';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import { onDestroy } from 'svelte';
	import ApprovalDecision from '../approval-decision.svelte';
	import RetryTaskButton from '../retry-task-button.svelte';
	import RunContentSharing from '../run-content-sharing.svelte';
	import { runShareText } from '../run-share-text';
	import ToolsUsedList from '../tools-used-list.svelte';
	import { toolsUsedIn } from '../tools-used';
	import { fetchTaskDetail, formatCostUSD, pendingApprovalOf, type TaskDetail, type TaskRunSummary } from '../runs-api';
	import { clearCachedRun, getCachedRunDetail, getOpenedRun, setCachedRunDetail } from '../runs-cache';
	import { formatDuration, formatTaskTimestamp, taskStatusLabel } from '../runs-view';
	import { tasksText } from '../text';
	import TaskRunStatus from '../task-run-status.svelte';

	const text = createPageText(tasksText);
	const cacheScope = page.data.workspaceScope ?? '';
	let detail = $state<TaskDetail | undefined>(undefined);
	let openedRun = $state<TaskRunSummary | undefined>(undefined);
	let isDetailCurrent = $state(false);
	let loadError = $state('');
	let pollTimer: ReturnType<typeof setTimeout> | undefined;
	let loadGeneration = 0;

	const taskRun = $derived(detail?.taskRun ?? openedRun);
	const requesterName = $derived(displayPersonName(taskRun?.requesterDisplayName || taskRun?.requesterPersonID));
	const runFacts = $derived(taskRun ? factsOf(taskRun) : []);
	const toolUses = $derived(toolsUsedIn(detail?.taskEvents ?? []));
	const pendingApproval = $derived(detail ? pendingApprovalOf(detail) : undefined);
	const taskShareText = $derived(detail ? runShareText(detail) : '');
	const taskListPath = $derived(taskListPathOf(page.url.pathname));

	async function load(taskRunID: string, generation: number) {
		loadError = '';
		try {
			const nextDetail = await fetchTaskDetail(taskRunID);
			if (generation !== loadGeneration || page.params.id !== taskRunID) return;
			detail = nextDetail;
			isDetailCurrent = true;
			setCachedRunDetail(cacheScope, nextDetail);
			if (isActiveTaskRunStatus(nextDetail.taskRun.status)) schedulePoll(taskRunID, generation);
		} catch (error) {
			if (generation !== loadGeneration || page.params.id !== taskRunID) return;
			isDetailCurrent = false;
			if (isRunsAccessDenied(error)) {
				detail = undefined;
				openedRun = undefined;
				clearCachedRun(cacheScope, taskRunID);
			}
			loadError = userFacingFailure('Loading the task run failed', error, { failed: text.detailLoadError });
		}
	}

	function reload() {
		loadGeneration += 1;
		isDetailCurrent = false;
		if (pollTimer) clearTimeout(pollTimer);
		void load(page.params.id ?? '', loadGeneration);
	}

	function schedulePoll(taskRunID: string, generation: number) {
		if (pollTimer) clearTimeout(pollTimer);
		pollTimer = setTimeout(() => void load(taskRunID, generation), 2000);
	}

	function isActiveTaskRunStatus(status: string): boolean {
		return ['planned', 'running', 'waiting_approval', 'waiting_user_input'].includes(status);
	}

	function factsOf(run: TaskRunSummary): { label: string; value: string }[] {
		return [
			{ label: text.columnRequester, value: requesterName },
			{ label: text.factStarted, value: formatTaskTimestamp(run.createdAt) },
			{ label: text.factDuration, value: formatDuration(Date.parse(run.updatedAt ?? '') - Date.parse(run.createdAt ?? '')) },
			{ label: text.factCost, value: run.llmCostUSD === undefined ? '' : formatCostUSD(run.llmCostUSD) }
		].filter((fact) => fact.value !== '');
	}

	$effect(() => {
		const taskRunID = page.params.id ?? '';
		loadGeneration += 1;
		const generation = loadGeneration;
		detail = getCachedRunDetail(cacheScope, taskRunID);
		openedRun = getOpenedRun(cacheScope, taskRunID);
		isDetailCurrent = false;
		if (pollTimer) clearTimeout(pollTimer);
		void load(taskRunID, generation);
	});

	onDestroy(() => {
		loadGeneration += 1;
		if (pollTimer) clearTimeout(pollTimer);
	});
</script>

<svelte:head>
	<title>{text.pageTitle}</title>
</svelte:head>

<main class="flex min-h-full w-full self-start flex-col gap-5 px-4 py-4 sm:px-6 sm:py-5 lg:px-8">
	<div data-page-header class="flex min-h-9 flex-wrap items-center justify-between gap-3">
		<Button href={taskListPath} variant="ghost" size="sm" class="max-sm:hidden">
			<ArrowLeftIcon data-icon="inline-start" />
			{text.backToList}
		</Button>
		{#if taskRun || !loadError}
			<div class="ml-auto flex flex-wrap items-center gap-2">
				{#if taskRun?.status === 'failed'}
					<RetryTaskButton taskRunID={taskRun.taskRunID} label={text.retryTask} pendingLabel={text.retryingTask} successMessage={text.retrySuccess} errorMessage={text.retryError} />
				{/if}
				<CopyButton text={taskShareText} disabled={!detail} />
			</div>
		{/if}
	</div>

	{#if loadError}
		<PageNotice icon={TriangleAlertIcon} title={loadError} />
	{/if}
	{#if taskRun || !loadError}
		<section class="flex flex-col gap-2">
			{#if taskRun}
				<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
					<TaskRunStatus status={taskRun.status} label={taskStatusLabel(taskRun.status, text)} class="text-xs" />
					{#each runFacts as fact, index (fact.label)}
						{#if index > 0}<span aria-hidden="true">·</span>{/if}
						<span title={fact.label} class="tabular-nums">{fact.value}</span>
					{/each}
				</div>
				{#if taskRun.isContentWithheld}
					<h1 class="text-lg leading-snug font-semibold">{text.runOf.replace('{name}', requesterName)}</h1>
				{:else}
					<h1 class="line-clamp-3 text-lg leading-snug font-semibold">{taskRun.prompt || taskRun.taskRunID}</h1>
				{/if}
				{#if taskRun.failureReason}
					<p class="text-sm text-destructive">{taskRun.failureReason}</p>
				{/if}
				{#if taskRun.result}
					<p class="mt-2 rounded-lg bg-muted/50 px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap">{taskRun.result}</p>
				{/if}
			{:else}
				<p role="status" aria-busy="true" class="sr-only">{text.title}</p>
				<div aria-hidden="true" class="flex h-4 items-center gap-2"><Skeleton class="h-3 w-12" /><Skeleton class="h-3 w-24" /><Skeleton class="h-3 w-28" /></div>
				<div aria-hidden="true" class="flex h-[1lh] items-center text-lg leading-snug"><Skeleton class="h-5 w-4/5 max-w-2xl" /></div>
				<div aria-hidden="true" class="mt-2 px-4 py-3 text-sm leading-relaxed">
					<div class="flex h-[1lh] items-center"><Skeleton class="h-4 w-full sm:w-1/2" /></div>
					<div class="flex h-[1lh] items-center sm:hidden"><Skeleton class="h-4 w-2/3" /></div>
				</div>
			{/if}
		</section>

		{#if detail}
			<RunContentSharing {detail} {text} onChanged={reload} />
		{/if}
		{#if pendingApproval}
			<ApprovalDecision approval={pendingApproval} {text} canDecide={isDetailCurrent} onDecided={reload} />
		{/if}

		{#if !detail && !loadError}
			<section class="flex flex-col gap-1">
				<h2 class="text-xs text-muted-foreground">{text.toolsUsed}</h2>
				<div role="status" aria-label={text.toolsUsed} aria-busy="true" data-testid="run-detail-loading-skeleton">
					<div aria-hidden="true" class="divide-y">
						{#each [0, 1, 2] as row (row)}
							<div class="flex h-10 min-w-0 items-center gap-3">
								<Skeleton class="size-4 shrink-0" />
								<Skeleton class="h-4 w-2/5" />
								<Skeleton class="ml-auto h-3 w-12 shrink-0" />
							</div>
						{/each}
					</div>
				</div>
			</section>
		{:else if toolUses.length > 0}
			<section class="flex flex-col gap-1">
				<h2 class="text-xs text-muted-foreground">{text.toolsUsed}</h2>
				<ToolsUsedList uses={toolUses} {text} />
			</section>
		{/if}
	{/if}
</main>
