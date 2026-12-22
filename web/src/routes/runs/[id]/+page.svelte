<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import { page } from '$app/state';
	import { taskListPathOf } from '$lib/app-shell';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Accordion from '$lib/components/ui/accordion';
	import * as Tabs from '$lib/components/ui/tabs';
	import * as Empty from '$lib/components/ui/empty';
	import { CopyButton } from '$lib/components/ui/copy-button';
	import { Input } from '$lib/components/ui/input';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { isRunsAccessDenied } from '../runs-read-error';
	import * as UnderlineTabs from '$lib/components/ui/underline-tabs';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { onDestroy, untrack } from 'svelte';
	import ApprovalDecision from '../approval-decision.svelte';
	import RetryTaskButton from '../retry-task-button.svelte';
	import RawDocument from '../raw-document.svelte';
	import RawLedgerView from '../raw-ledger-view.svelte';
	import { filterLedger, groupLedger } from '../raw-ledger';
	import SummaryFacts, { type SummaryFact } from '../summary-facts.svelte';
	import IntakeDecisionStep from '../intake-decision-step.svelte';
	import TaskStep from '../task-step.svelte';
	import { buildTaskStory } from '../task-story';
	import {
		eventLane,
		fetchServiceLogs,
		fetchTaskDetail,
		formatCostUSD,
		formatEventBody,
		pendingApprovalOf,
		summarizeTimeline,
		taskDetailShareText,
		type TaskDetail,
		type TaskEvent,
		type TaskRunSummary,
		type TimelineSummary
	} from '../runs-api';
	import { clearCachedRun, getCachedRunDetail, getOpenedRun, setCachedRunDetail } from '../runs-cache';
	import {
		formatDuration,
		formatLatency,
		formatTaskTimestamp,
		taskStatusLabel
	} from '../runs-view';
	import { tasksText } from '../text';
	import TaskRunStatus from '../task-run-status.svelte';

	const text = createPageText(tasksText);
	const cacheScope = page.data.workspaceScope ?? '';
	let detail = $state<TaskDetail | undefined>(undefined);
	let openedRun = $state<TaskRunSummary | undefined>(undefined);
	let isDetailCurrent = $state(false);
	let loadError = $state('');
	let selectedTab = $state('story');
	let selectedEventLane = $state('all');
	let eventSearchQuery = $state('');
	let serviceLogLines = $state<string[] | undefined>(undefined);
	let serviceLogsLoading = $state(false);
	let serviceLogsError = $state('');
	let pollTimer: ReturnType<typeof setTimeout> | undefined;
	let loadGeneration = 0;

	const taskRun = $derived(detail?.taskRun ?? openedRun);
	const story = $derived(buildTaskStory(detail?.taskEvents ?? []));
	const runDuration = $derived(formatDuration(Date.parse(taskRun?.updatedAt ?? '') - Date.parse(taskRun?.createdAt ?? '')));
	const runFacts = $derived(detail ? factsOf(summarizeTimeline(detail.taskEvents), runDuration) : factsBeforeDetail());
	const pendingApproval = $derived(detail ? pendingApprovalOf(detail) : undefined);
	const ledgerSections = $derived(detail ? filterLedger(groupLedger(detail.taskEvents), isEventShown) : []);
	const taskShareText = $derived(detail ? taskDetailShareText(detail) : '');
	const eventLaneFilters = $derived(buildEventLaneFilters(detail?.taskEvents ?? []));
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
				serviceLogLines = undefined;
				clearCachedRun(cacheScope, taskRunID);
			}
			loadError = userFacingFailure('Loading the task run failed', error, { failed: text.detailLoadError });
		}
	}

	function reloadAfterDecision() {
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

	async function loadServiceLogs() {
		serviceLogsLoading = true;
		serviceLogsError = '';
		try {
			const logsResponse = await fetchServiceLogs('blueclaw', page.params.id ?? '');
			serviceLogLines = logsResponse.lines;
		} catch {
			serviceLogsError = text.serviceLogsError;
		} finally {
			serviceLogsLoading = false;
		}
	}

	function isEventShown(taskEvent: TaskEvent): boolean {
		const query = eventSearchQuery.trim().toLowerCase();
		if (selectedEventLane !== 'all' && selectedEventLane !== eventLane(taskEvent.name)) return false;
		if (!query) return true;
		return `${taskEvent.name}\n${formatEventBody(taskEvent.body)}`.toLowerCase().includes(query);
	}

	function buildEventLaneFilters(taskEvents: TaskEvent[]) {
		const counts = taskEvents.reduce(
			(result, taskEvent) => {
				const lane = eventLane(taskEvent.name);
				result[lane] += 1;
				result.all += 1;
				return result;
			},
			{ all: 0, llm: 0, tool: 0, failure: 0, other: 0 }
		);
		return [
			{ value: 'all', label: text.allEvents, count: counts.all },
			{ value: 'llm', label: text.laneLLM, count: counts.llm },
			{ value: 'tool', label: text.laneTool, count: counts.tool },
			{ value: 'failure', label: text.laneFailure, count: counts.failure },
			{ value: 'other', label: text.laneOther, count: counts.other }
		].filter((filter) => filter.value === 'all' || filter.count > 0);
	}

	let openStepValues = $state<string[]>([]);

	const openedFailedStepKeys = new Set<string>();

	$effect(() => {
		const newlyFailedKeys = story.steps.filter((step) => step.isFailed && !openedFailedStepKeys.has(step.key)).map((step) => step.key);
		if (newlyFailedKeys.length === 0) return;
		newlyFailedKeys.forEach((key) => openedFailedStepKeys.add(key));
		openStepValues = [...untrack(() => openStepValues), ...newlyFailedKeys];
	});

	function timesText(count: number): string {
		return text.timesValue.replace('{count}', count.toLocaleString());
	}

	function factsBeforeDetail(): SummaryFact[] {
		const facts: SummaryFact[] = [
			{ label: text.factDuration, value: runDuration || undefined },
			{ label: text.factModelCalls, value: openedRun?.llmCallCount === undefined ? undefined : timesText(openedRun.llmCallCount) },
			{ label: text.factModelLatency },
			{ label: text.factTotalTokens },
			{ label: text.factCost, value: openedRun?.llmCostUSD === undefined ? undefined : formatCostUSD(openedRun.llmCostUSD) },
			{ label: text.factToolCalls }
		];
		return loadError ? facts.filter((fact) => fact.value !== undefined) : facts;
	}

	function factsOf(timelineSummary: TimelineSummary, duration: string): SummaryFact[] {
		return [
			...(duration ? [{ label: text.factDuration, value: duration }] : []),
			{ label: text.factModelCalls, value: timesText(timelineSummary.llmCallCount) },
			{ label: text.factModelLatency, value: formatLatency(timelineSummary.llmLatencyMS) },
			{ label: text.factTotalTokens, value: timelineSummary.llmTotalTokens.toLocaleString() },
			{ label: text.factCost, value: formatCostUSD(timelineSummary.llmCostUSD) },
			...(timelineSummary.learningCostUSD > 0 ? [{ label: text.factLearningCost, value: formatCostUSD(timelineSummary.learningCostUSD) }] : []),
			{ label: text.factToolCalls, value: timesText(timelineSummary.toolCallCount) }
		];
	}

	$effect(() => {
		if (selectedTab !== 'logs') return;
		if (serviceLogLines !== undefined || serviceLogsLoading || serviceLogsError !== '') return;
		void loadServiceLogs();
	});

	$effect(() => {
		const taskRunID = page.params.id ?? '';
		loadGeneration += 1;
		const generation = loadGeneration;
		detail = getCachedRunDetail(cacheScope, taskRunID);
		openedRun = getOpenedRun(cacheScope, taskRunID);
		isDetailCurrent = false;
		serviceLogLines = undefined;
		serviceLogsError = '';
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
					{#if taskRun.requesterDisplayName || taskRun.requesterPersonID}
						<span>{displayPersonName(taskRun.requesterDisplayName || taskRun.requesterPersonID)}</span>
						<span aria-hidden="true">·</span>
					{/if}
					<span>{formatTaskTimestamp(taskRun.createdAt)}</span>
				</div>
				<h1 class="line-clamp-3 text-lg leading-snug font-semibold">{taskRun.prompt || taskRun.taskRunID}</h1>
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
			{#if runFacts.length > 0}
				<div class="mt-2">
					<SummaryFacts facts={runFacts} />
				</div>
			{/if}
			{#if pendingApproval}
				<ApprovalDecision approval={pendingApproval} {text} canDecide={isDetailCurrent} onDecided={reloadAfterDecision} />
			{/if}
		</section>

		<UnderlineTabs.Root bind:value={selectedTab} class="min-w-0">
			<UnderlineTabs.List>
				<UnderlineTabs.Trigger value="story">{text.storyTab}</UnderlineTabs.Trigger>
				<UnderlineTabs.Trigger value="timeline">{text.rawTab}</UnderlineTabs.Trigger>
				<UnderlineTabs.Trigger value="logs">{text.logsTab}</UnderlineTabs.Trigger>
			</UnderlineTabs.List>

			<UnderlineTabs.Content value="story" class="min-w-0">
				{#if !detail}
					{#if !loadError}
						<div role="status" aria-label={text.storyTab} aria-busy="true" data-testid="run-detail-loading-skeleton">
							<div aria-hidden="true" class="divide-y">
								{#each [0, 1, 2] as step (step)}
									<div>
										<div class="flex min-w-0 items-center gap-3 border border-transparent py-2.5">
											<Skeleton class="size-4 shrink-0" />
											<div class="flex h-5 min-w-0 flex-1 items-center"><Skeleton class="h-4 w-3/5" /></div>
											<Skeleton class="h-3 w-8 shrink-0" />
											<div class="size-4 shrink-0"></div>
										</div>
									</div>
								{/each}
							</div>
						</div>
					{/if}
				{:else if story.steps.length === 0 && !story.intakeDecision}
					{#if !loadError}
						<Empty.Root><Empty.Header><Empty.Title>{text.noSteps}</Empty.Title></Empty.Header></Empty.Root>
					{/if}
				{:else}
					<Accordion.Root type="multiple" bind:value={openStepValues}>
						{#if story.intakeDecision}
							<IntakeDecisionStep decision={story.intakeDecision} isOpen={openStepValues.includes('intake-decision')} {text} />
						{/if}
						{#each story.steps as step (step.key)}
							<TaskStep {step} isOpen={openStepValues.includes(step.key)} {text} />
						{/each}
					</Accordion.Root>
				{/if}
			</UnderlineTabs.Content>

			<UnderlineTabs.Content value="timeline" class="flex min-w-0 flex-col gap-3">
				<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
					<Tabs.Root bind:value={selectedEventLane}>
						<Tabs.List>
							{#each eventLaneFilters as filter (filter.value)}
								<Tabs.Trigger value={filter.value}>{filter.label}</Tabs.Trigger>
							{/each}
						</Tabs.List>
					</Tabs.Root>
					<label class="relative min-w-0 sm:w-64">
						<SearchIcon class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
						<Input bind:value={eventSearchQuery} aria-label={text.searchEvents} placeholder={text.searchEvents} class="pl-8" />
					</label>
				</div>
				{#if !detail}
					{#if !loadError}
						<div role="status" aria-label={text.rawTab} aria-busy="true">
							<div aria-hidden="true" class="text-sm">
								<div class="flex h-8 items-center"><Skeleton class="h-4 w-1/3" /></div>
								<div class="flex h-8 items-center"><Skeleton class="h-4 w-1/2" /></div>
								<div class="flex h-8 items-center"><Skeleton class="h-4 w-2/5" /></div>
							</div>
						</div>
					{/if}
				{:else if ledgerSections.length === 0}
					{#if !loadError}
						<Empty.Root>
							<Empty.Header><Empty.Title>{eventSearchQuery.trim() || selectedEventLane !== 'all' ? text.noMatchingEvents : text.noEvents}</Empty.Title></Empty.Header>
							{#if eventSearchQuery.trim() || selectedEventLane !== 'all'}
								<Empty.Content><Button variant="outline" size="sm" onclick={() => { eventSearchQuery = ''; selectedEventLane = 'all'; }}>{text.clearFilters}</Button></Empty.Content>
							{/if}
						</Empty.Root>
					{/if}
				{:else}
					<RawLedgerView sections={ledgerSections} {text} />
				{/if}
			</UnderlineTabs.Content>

			<UnderlineTabs.Content value="logs" class="flex min-w-0 flex-col gap-3">
				<div class="flex justify-end">
					<RefreshButton refresh={loadServiceLogs} disabled={serviceLogsLoading} variant="outline" size="sm" showsLabel label={text.refresh} />
				</div>
					{#if serviceLogsError}
						<p class="text-sm text-destructive">{serviceLogsError}</p>
					{:else if serviceLogsLoading && (serviceLogLines === undefined || serviceLogLines.length === 0)}
						<div role="status" aria-label={text.logsTab} aria-busy="true" class="rounded-lg border bg-muted/30 py-2 pr-10 pl-3 text-xs leading-relaxed" data-testid="service-logs-loading-skeleton"><div aria-hidden="true">{#each [0, 1, 2] as line (line)}<div class="flex h-[1lh] items-center"><Skeleton class="h-3 w-3/5" /></div>{/each}</div></div>
				{:else if serviceLogLines?.length === 0 && !serviceLogsLoading && !serviceLogsError}
					<Empty.Root><Empty.Header><Empty.Title>{text.serviceLogsEmpty}</Empty.Title></Empty.Header></Empty.Root>
				{:else if serviceLogLines && serviceLogLines.length > 0}
					<RawDocument document={serviceLogLines.join('\n')} />
				{/if}
			</UnderlineTabs.Content>
		</UnderlineTabs.Root>
	{/if}
</main>
