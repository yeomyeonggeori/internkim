<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import * as Empty from '$lib/components/ui/empty';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Table from '$lib/components/ui/table';
	import * as Tabs from '$lib/components/ui/tabs';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MessageReport, ReportDecision, ReportStatus } from '$lib/messenger/message-reports';
	import { agentName } from '$lib/messenger/messenger-people';
	import { reportStatuses } from '$lib/messenger/report-and-block-contract';
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { toast } from 'svelte-sonner';
	import { pendingReportCount } from './pending-report-count';
	import ReportCard from './report-card.svelte';
	import { decide, readNextPage, reloadReports, rememberDecided, reportReads, type DecisionOutcome } from './report-decisions';
	import ReportRow from './report-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);

	let status = $state<ReportStatus>('pending');
	let failedStatus = $state<ReportStatus | null>(null);
	let isReadingMore = $state(false);
	const workingReportIDs = new SvelteSet<string>();

	const shown = $derived(reportReads[status].value);
	const hasLoadError = $derived(failedStatus === status);
	const isPending = $derived(status === 'pending');
	const pendingCount = $derived(pendingReportCount());
	const pendingTabLabel = $derived(pendingCount === undefined ? text.pendingReports : `${text.pendingReports} ${pendingCount}`);
	const dayFormat = $derived(new Intl.DateTimeFormat(currentLocale.value, { dateStyle: 'medium' }));

	async function load(which: ReportStatus): Promise<void> {
		try {
			await reportReads[which].refresh();
			if (failedStatus === which) failedStatus = null;
		} catch (failure) {
			console.error('the reports were not read', { status: which, failure });
			failedStatus = which;
		}
	}

	function show(next: string): void {
		const chosen = reportStatuses.find((candidate) => candidate === next);
		if (!chosen) return;
		status = chosen;
		if (reportReads[chosen].value === undefined) void load(chosen);
	}

	async function readMore(): Promise<void> {
		isReadingMore = true;
		try {
			await readNextPage(status);
		} catch (failure) {
			console.error('the next page of reports was not read', { status, failure });
			toast.error(text.reportsLoadFailed);
		} finally {
			isReadingMore = false;
		}
	}

	function reportedNameOf(report: MessageReport): string {
		if (report.reportedKind === 'agent') return agentName();
		return report.reported?.name ?? text.memberWhoLeft;
	}

	function announce(outcome: DecisionOutcome, reportID: string): void {
		if (outcome === 'decided') {
			rememberDecided(reportID);
			toast.success(text.reportDecided);
			return;
		}
		if (outcome === 'messageNotRemoved') {
			toast.error(text.reportedMessageNotRemoved);
			return;
		}
		if (outcome === 'messageCannotBeRemoved') {
			toast.error(text.reportedMessageCannotBeRemoved.replace('{dismiss}', text.dismissReport));
			return;
		}
		if (outcome === 'alreadyHandled') {
			toast.info(text.reportAlreadyHandled);
			void reloadReports().catch((failure: unknown) => console.error('the reports were not reloaded', { failure }));
			return;
		}
		toast.error(text.reportDecisionFailed);
	}

	async function settle(report: MessageReport, decision: ReportDecision): Promise<void> {
		workingReportIDs.add(report.id);
		const outcome = await decide(report.id, decision);
		workingReportIDs.delete(report.id);
		announce(outcome, report.id);
	}

	function choose(report: MessageReport, decision: ReportDecision): void {
		if (decision !== 'removed') {
			void settle(report, decision);
			return;
		}
		confirmDelete({
			title: text.removeReportedMessageTitle,
			description: text.removeReportedMessageDescription,
			confirm: { text: text.removeReportedMessage },
			cancel: { text: text.cancel },
			onConfirm: () => settle(report, decision)
		});
	}

	onMount(() => void load('pending'));
</script>

<section class="grid gap-4">
	<p class="text-sm text-muted-foreground">{isPending ? text.reportsDescription : text.resolvedReportsDescription}</p>
	<Tabs.Root value={status} onValueChange={show}>
		<Tabs.List aria-label={text.reportStatus}>
			<Tabs.Trigger value="pending">{pendingTabLabel}</Tabs.Trigger>
			<Tabs.Trigger value="resolved">{text.resolvedReports}</Tabs.Trigger>
		</Tabs.List>
	</Tabs.Root>
	{#if hasLoadError}<p role="alert" class="text-sm text-destructive">{text.reportsLoadFailed}</p>{/if}
	{#if !shown && !hasLoadError}
		<Card.Root>
			<Card.Content class="grid gap-3">
				<p role="status" aria-busy="true" aria-label={text.sections.reports} class="sr-only"></p>
				{#each [0, 1] as placeholder (placeholder)}
					<div aria-hidden="true" class="grid gap-2">
						<div class="flex items-center gap-2"><Skeleton class="h-5 w-14" /><Skeleton class="h-3.5 w-24" /></div>
						<Skeleton class="h-3.5 w-2/3" />
					</div>
				{/each}
			</Card.Content>
		</Card.Root>
	{:else if shown && shown.reports.length === 0}
		<Card.Root>
			<Card.Content>
				<Empty.Root>
					<Empty.Header>
						<Empty.Title>{isPending ? text.noPendingReports : text.noResolvedReports}</Empty.Title>
						<Empty.Description>{isPending ? text.noPendingReportsDescription : text.noResolvedReportsDescription}</Empty.Description>
					</Empty.Header>
				</Empty.Root>
			</Card.Content>
		</Card.Root>
	{:else if shown}
		<Card.Root class="max-sm:hidden">
			<Card.Content>
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head class="w-[38%]">{text.reportContent}</Table.Head>
							<Table.Head>{text.reportedPerson}</Table.Head>
							<Table.Head>{text.reporterPerson}</Table.Head>
							<Table.Head>{isPending ? text.reportDate : text.reportResult}</Table.Head>
							<Table.Head>{isPending ? text.reportDecision : text.reportResolvedBy}</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each shown.reports as report (report.id)}
							<ReportRow {report} reportedName={reportedNameOf(report)} {dayFormat} isWorking={workingReportIDs.has(report.id)} {choose} />
						{/each}
					</Table.Body>
				</Table.Root>
			</Card.Content>
		</Card.Root>
		<div class="grid gap-3 sm:hidden">
			{#each shown.reports as report (report.id)}
				<ReportCard {report} reportedName={reportedNameOf(report)} {dayFormat} isWorking={workingReportIDs.has(report.id)} {choose} />
			{/each}
		</div>
		{#if shown.nextCursor}
			<Button variant="outline" class="justify-self-center" disabled={isReadingMore} onclick={readMore}>{text.moreReports}</Button>
		{/if}
	{/if}
	<p class="text-xs text-muted-foreground">{isPending ? text.pendingReportsNote : text.resolvedReportsNote}</p>
</section>
