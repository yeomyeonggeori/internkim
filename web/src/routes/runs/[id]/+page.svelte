<script lang="ts">
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import { page } from '$app/state';
	import { taskListPathOf } from '$lib/app-shell';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Accordion from '$lib/components/ui/accordion';
	import * as Tabs from '$lib/components/ui/tabs';
	import * as Card from '$lib/components/ui/card';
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
	import type { Fact } from '../fact-list.svelte';
	import SummaryFacts from '../summary-facts.svelte';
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
		type TimelineSummary
	} from '../runs-api';
	import {
		formatDuration,
		formatLatency,
		formatTaskTimestamp,
		taskStatusLabel
	} from '../runs-view';
	import { tasksText } from '../text';
	import TaskRunStatus from '../task-run-status.svelte';

	const text = createPageText(tasksText);
	let detail = $state<TaskDetail | undefined>(undefined);
	let loadError = $state('');
	let detailLoading = $state(true);
	let selectedTab = $state('story');
	let selectedEventLane = $state('all');
	let eventSearchQuery = $state('');
	let serviceLogLines = $state<string[] | undefined>(undefined);
	let serviceLogsLoading = $state(false);
	let serviceLogsError = $state('');
	let pollTimer: ReturnType<typeof setTimeout> | undefined;
	let loadGeneration = 0;

	const summary = $derived(detail ? summarizeTimeline(detail.taskEvents) : undefined);
	const story = $derived(buildTaskStory(detail?.taskEvents ?? []));
	const runDuration = $derived(detail ? formatDuration(Date.parse(detail.taskRun.updatedAt ?? '') - Date.parse(detail.taskRun.createdAt ?? '')) : '');
	const runFacts = $derived(factsOf(summary, runDuration, detail?.taskRun.learningCostUSD));
	const loadingFactLabels = $derived([
		text.factDuration,
		text.factModelCalls,
		text.factModelLatency,
		text.factTotalTokens,
		text.factCost,
		text.factToolCalls
	]);
	const pendingApproval = $derived(detail ? pendingApprovalOf(detail) : undefined);
	const ledgerSections = $derived(detail ? filterLedger(groupLedger(detail.taskEvents), isEventShown) : []);
	const taskShareText = $derived(detail ? taskDetailShareText(detail) : '');
	const eventLaneFilters = $derived(detail ? buildEventLaneFilters(detail.taskEvents) : []);
	const taskListPath = $derived(taskListPathOf(page.url.pathname));

	async function load(taskRunID: string, generation: number) {
		detailLoading = true;
		loadError = '';
		try {
			const nextDetail = await fetchTaskDetail(taskRunID);
			if (generation !== loadGeneration || page.params.id !== taskRunID) return;
			detail = nextDetail;
			if (isActiveTaskRunStatus(nextDetail.taskRun.status)) schedulePoll(taskRunID, generation);
		} catch (error) {
			if (generation !== loadGeneration || page.params.id !== taskRunID) return;
			if (isRunsAccessDenied(error)) {
				detail = undefined;
				serviceLogLines = undefined;
			}
			loadError = text.detailLoadError;
		} finally {
			if (generation === loadGeneration && page.params.id === taskRunID) detailLoading = false;
		}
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

	function factsOf(timelineSummary: TimelineSummary | undefined, duration: string, learningCostUSD: number | undefined): Fact[] {
		const facts: Fact[] = duration ? [{ label: text.factDuration, value: duration }] : [];
		if (!timelineSummary) return facts;
		return [
			...facts,
			{ label: text.factModelCalls, value: text.timesValue.replace('{count}', timelineSummary.llmCallCount.toLocaleString()) },
			{ label: text.factModelLatency, value: formatLatency(timelineSummary.llmLatencyMS) },
			{ label: text.factTotalTokens, value: timelineSummary.llmTotalTokens.toLocaleString() },
			{ label: text.factCost, value: formatCostUSD(timelineSummary.llmCostUSD) },
			...(learningCostUSD ? [{ label: text.factLearningCost, value: formatCostUSD(learningCostUSD) }] : []),
			{ label: text.factToolCalls, value: text.timesValue.replace('{count}', timelineSummary.toolCallCount.toLocaleString()) }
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
		detail = undefined;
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
	<div class="flex flex-wrap items-center justify-between gap-3">
		<Button href={taskListPath} variant="ghost" size="sm">
			<ArrowLeftIcon data-icon="inline-start" />
			{text.backToList}
		</Button>
		{#if detail}
			<div class="flex flex-wrap items-center gap-2">
				{#if detail.taskRun.status === 'failed'}
					<RetryTaskButton taskRunID={detail.taskRun.taskRunID} label={text.retryTask} pendingLabel={text.retryingTask} successMessage={text.retrySuccess} errorMessage={text.retryError} />
				{/if}
				<CopyButton text={taskShareText} />
			</div>
		{:else if !loadError}
			<CopyButton text="" disabled />
		{/if}
	</div>

	{#if loadError}
		<Card.Root size="sm" class="border-destructive/30">
			<Card.Content class="text-sm text-destructive">{loadError}</Card.Content>
		</Card.Root>
		{/if}
		{#if !detail && !loadError}
			<section role="status" aria-label={text.pageTitle} aria-busy="true" data-testid="run-detail-loading-skeleton">
				<div aria-hidden="true" class="flex min-w-0 flex-col gap-5">
					<div class="flex min-w-0 flex-col gap-2">
						<div class="flex h-4 items-center gap-2"><Skeleton class="h-3 w-12" /><Skeleton class="h-3 w-24" /><Skeleton class="h-3 w-28" /></div>
						<div class="flex h-[1lh] items-center text-lg leading-snug"><Skeleton class="h-5 w-4/5 max-w-2xl" /></div>
						<div class="mt-2 rounded-lg bg-muted/50 px-4 py-3 text-sm leading-relaxed">
							<div class="flex h-[1lh] items-center"><Skeleton class="h-4 w-full sm:w-3/4" /></div>
							<div class="flex h-[1lh] items-center sm:hidden"><Skeleton class="h-4 w-2/3" /></div>
						</div>
						<dl class="mt-2 grid grid-cols-2 overflow-hidden rounded-lg border bg-card sm:grid-cols-3 lg:grid-flow-col lg:grid-cols-none lg:auto-cols-fr">
							{#each loadingFactLabels as label (label)}
								<div class="-mr-px -mb-px flex min-w-0 flex-col gap-1 border-r border-b px-3 py-2.5 sm:px-4 sm:py-3">
									<dt class="text-xs text-muted-foreground">{label}</dt>
									<dd class="flex h-5 items-center sm:h-6"><Skeleton class="h-4 w-20 sm:h-5" /></dd>
								</div>
							{/each}
						</dl>
					</div>
					<div class="flex min-w-0 flex-col gap-2">
						<UnderlineTabs.Root value="story">
							<UnderlineTabs.List>
								<UnderlineTabs.Trigger value="story" disabled>{text.storyTab}</UnderlineTabs.Trigger>
								<UnderlineTabs.Trigger value="timeline" disabled>{text.rawTab}</UnderlineTabs.Trigger>
								<UnderlineTabs.Trigger value="logs" disabled>{text.logsTab}</UnderlineTabs.Trigger>
							</UnderlineTabs.List>
						</UnderlineTabs.Root>
						<div class="divide-y">
							{#each [0, 1, 2] as step (step)}
								<div>
									<div class="flex min-w-0 items-center gap-3 border border-transparent py-2.5">
										<Skeleton class="size-4 shrink-0" />
										<div class="flex h-5 min-w-0 flex-1 items-center"><Skeleton class="h-4 w-3/5" /></div>
										<Skeleton class="h-3 w-12 shrink-0" /><Skeleton class="size-4 shrink-0" />
									</div>
								</div>
							{/each}
						</div>
					</div>
				</div>
			</section>
		{:else if detail}
		<section class="flex flex-col gap-2">
			<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
				<TaskRunStatus status={detail.taskRun.status} label={taskStatusLabel(detail.taskRun.status, text)} class="text-xs" />
				{#if detail.taskRun.requesterDisplayName || detail.taskRun.requesterPersonID}
					<span>{displayPersonName(detail.taskRun.requesterDisplayName || detail.taskRun.requesterPersonID)}</span>
					<span aria-hidden="true">·</span>
				{/if}
				<span>{formatTaskTimestamp(detail.taskRun.createdAt)}</span>
			</div>
			<h1 class="line-clamp-3 text-lg leading-snug font-semibold">{detail.taskRun.prompt || detail.taskRun.taskRunID}</h1>
			{#if detail.taskRun.failureReason}
				<p class="text-sm text-destructive">{detail.taskRun.failureReason}</p>
			{/if}
			{#if detail.taskRun.result}
				<p class="mt-2 rounded-lg bg-muted/50 px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap">{detail.taskRun.result}</p>
			{/if}
			<div class="mt-2">
				<SummaryFacts facts={runFacts} />
			</div>
			{#if pendingApproval}
				<ApprovalDecision approval={pendingApproval} {text} onDecided={() => void load(page.params.id ?? '', loadGeneration)} />
			{/if}
		</section>

		<UnderlineTabs.Root bind:value={selectedTab} class="min-w-0">
			<UnderlineTabs.List>
				<UnderlineTabs.Trigger value="story">{text.storyTab}</UnderlineTabs.Trigger>
				<UnderlineTabs.Trigger value="timeline">{text.rawTab}</UnderlineTabs.Trigger>
				<UnderlineTabs.Trigger value="logs">{text.logsTab}</UnderlineTabs.Trigger>
			</UnderlineTabs.List>

			<UnderlineTabs.Content value="story" class="min-w-0">
				{#if story.steps.length === 0 && !story.intakeDecision}
					{#if !detailLoading && !loadError}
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
				{#if ledgerSections.length === 0}
					{#if !detailLoading && !loadError}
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
						<div role="status" aria-label={text.logsTab} aria-busy="true" class="grid gap-2 rounded-lg border bg-muted/30 p-4" data-testid="service-logs-loading-skeleton"><div aria-hidden="true" class="grid gap-2">{#each [0, 1, 2, 3, 4, 5] as line (line)}<Skeleton class="h-3 w-4/5" />{/each}</div></div>
				{:else if serviceLogLines?.length === 0 && !serviceLogsLoading && !serviceLogsError}
					<Empty.Root><Empty.Header><Empty.Title>{text.serviceLogsEmpty}</Empty.Title></Empty.Header></Empty.Root>
				{:else if serviceLogLines && serviceLogLines.length > 0}
					<RawDocument document={serviceLogLines.join('\n')} />
				{/if}
			</UnderlineTabs.Content>
		</UnderlineTabs.Root>
	{/if}
</main>
