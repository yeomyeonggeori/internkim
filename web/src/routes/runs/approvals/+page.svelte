<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Empty from '$lib/components/ui/empty';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import HourglassIcon from '@lucide/svelte/icons/hourglass';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import { page } from '$app/state';
	import { taskListPathOf, taskRunDetailPathOf } from '$lib/app-shell';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { onMount } from 'svelte';
	import ApprovalDecision from '../approval-decision.svelte';
	import {
		fetchRunsWaitingForApproval,
		fetchTaskDetail,
		pendingApprovalOf,
		type PendingApproval,
		type TaskRunSummary
	} from '../runs-api';
	import { clearCachedRuns, getCachedApprovals, setCachedApprovals, setOpenedRun } from '../runs-cache';
	import { formatTaskTimestamp } from '../runs-view';
	import { tasksText } from '../text';
	import { isRunsAccessDenied } from '../runs-read-error';

	const text = createPageText(tasksText);
	const cacheScope = page.data.workspaceScope ?? '';
	let approvals = $state<PendingApproval[] | undefined>(getCachedApprovals(cacheScope));
	let decidableTaskRunIDs = $state<string[]>([]);
	let loadError = $state('');
	let isLoading = $state(false);
	let loadGeneration = 0;

	async function load() {
		const generation = ++loadGeneration;
		isLoading = true;
		loadError = '';
		decidableTaskRunIDs = [];
		try {
			const waitingRuns = await fetchRunsWaitingForApproval();
			if (generation !== loadGeneration) return;
			showApprovals(waitingRuns.map(withKnownQuestion));
			await Promise.all(waitingRuns.map((taskRun) => loadQuestion(taskRun.taskRunID, generation)));
		} catch (error) {
			if (generation !== loadGeneration) return;
			if (isRunsAccessDenied(error)) forgetApprovals();
			loadError = userFacingFailure('Loading the approvals failed', error, { failed: text.approvalsLoadError });
		} finally {
			if (generation === loadGeneration) isLoading = false;
		}
	}

	function withKnownQuestion(taskRun: TaskRunSummary): PendingApproval {
		const known = approvals?.find((approval) => approval.taskRun.taskRunID === taskRun.taskRunID);
		return { taskRun, question: known?.question };
	}

	async function loadQuestion(taskRunID: string, generation: number) {
		const answered = pendingApprovalOf(await fetchTaskDetail(taskRunID));
		if (generation !== loadGeneration || !approvals) return;
		if (!answered) {
			removeApproval(taskRunID);
			return;
		}
		showApprovals(approvals.map((approval) => (approval.taskRun.taskRunID === taskRunID ? answered : approval)));
		decidableTaskRunIDs = [...decidableTaskRunIDs, taskRunID];
	}

	function showApprovals(shown: PendingApproval[]) {
		approvals = shown;
		setCachedApprovals(cacheScope, shown);
	}

	function forgetApprovals() {
		approvals = undefined;
		clearCachedRuns(cacheScope);
	}

	function removeApproval(taskRunID: string) {
		showApprovals((approvals ?? []).filter((approval) => approval.taskRun.taskRunID !== taskRunID));
	}

	onMount(load);
</script>

<svelte:head>
	<title>{text.approvalsPageTitle}</title>
</svelte:head>

<main class="flex min-h-full w-full self-start flex-col gap-5 px-4 py-4 sm:px-6 sm:py-5 lg:px-8">
	<div data-page-header class="flex min-h-9 flex-wrap items-center justify-between gap-3">
		<h1 class="text-xl font-semibold">{text.approvalsTitle}</h1>
		<div class="flex items-center gap-2">
			<Button href={taskListPathOf(page.url.pathname)} variant="ghost" size="sm" class="max-sm:hidden">
				<ArrowLeftIcon data-icon="inline-start" />
				{text.backToList}
			</Button>
			<Button variant="outline" size="sm" disabled={isLoading} onclick={load}>
				<RefreshCwIcon data-icon="inline-start" />
				{text.refresh}
			</Button>
		</div>
	</div>

	{#if loadError}
		<PageNotice icon={TriangleAlertIcon} title={loadError} />
		{/if}
		{#if !approvals}
			{#if !loadError}
				<Card.Root role="status" aria-label={text.approvalsTitle} aria-busy="true" data-testid="approvals-loading-skeleton">
					<Card.Header aria-hidden="true" class="gap-3">
						<div class="flex h-5 items-center gap-2"><Skeleton class="h-4 w-16" /><Skeleton class="h-3 w-24" /><Skeleton class="h-3 w-12" /></div>
						<div class="flex h-[1lh] items-center text-base leading-snug"><Skeleton class="h-4 w-1/2" /></div>
					</Card.Header>
					<Card.Content aria-hidden="true" class="flex flex-col gap-3">
						<div class="flex h-4 items-center"><Skeleton class="h-3 w-16" /></div>
						<div class="flex h-[1lh] items-center"><Skeleton class="h-4 w-2/5" /></div>
					</Card.Content>
				</Card.Root>
			{/if}
		{:else if approvals.length === 0}
			{#if !loadError}
				<Empty.Root class="flex-none">
					<Empty.Header>
						<Empty.Title>{text.approvalsEmpty}</Empty.Title>
					</Empty.Header>
				</Empty.Root>
			{/if}
		{:else}
		<section class="flex flex-col gap-4">
			{#each approvals as approval (approval.taskRun.taskRunID)}
				<Card.Root>
					<Card.Header class="gap-3">
						<div class="flex min-w-0 flex-wrap items-center gap-2">
							<Badge variant="outline">
								<HourglassIcon />
								{text.statusWaitingApproval}
							</Badge>
							{#if approval.taskRun.requesterDisplayName || approval.taskRun.requesterPersonID}
								<span class="text-xs text-muted-foreground">
								{text.requesterLabel}: {displayPersonName(approval.taskRun.requesterDisplayName || approval.taskRun.requesterPersonID)}
								</span>
							{/if}
							<span class="text-xs text-muted-foreground">{formatTaskTimestamp(approval.taskRun.updatedAt)}</span>
						</div>
						<Card.Title class="text-base">{approval.taskRun.prompt || '—'}</Card.Title>
					</Card.Header>
					<Card.Content>
						<ApprovalDecision
							{approval}
							{text}
							canDecide={decidableTaskRunIDs.includes(approval.taskRun.taskRunID)}
							isAwaitingQuestion={approval.question === undefined && !loadError}
							onDecided={() => removeApproval(approval.taskRun.taskRunID)}
						/>
					</Card.Content>
					<Card.Footer>
						<Button
							href={taskRunDetailPathOf(page.url.pathname, approval.taskRun.taskRunID)}
							variant="ghost"
							size="sm"
							onclick={() => setOpenedRun(cacheScope, approval.taskRun)}
						>
							{text.openLedger}
						</Button>
					</Card.Footer>
				</Card.Root>
			{/each}
		</section>
	{/if}
</main>
