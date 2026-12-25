<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import * as Tabs from '$lib/components/ui/tabs';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MessageReport, ReportDecision } from '$lib/messenger/message-reports';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { pendingReportCount } from './pending-report-count';
	import ReportRow from './report-row.svelte';
	import { ReportsState } from './reports-state.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const reports = new ReportsState(text);

	const shown = $derived(reports.shown);
	const pendingCount = $derived(pendingReportCount());
	const pendingTabLabel = $derived(pendingCount === undefined ? text.pendingReports : `${text.pendingReports} ${pendingCount}`);
	const words = $derived(
		reports.chosenStatus === 'pending'
			? {
					title: text.pendingReportsTitle,
					description: text.reportsDescription,
					none: `${text.noPendingReports} ${text.noPendingReportsDescription}`,
					note: text.pendingReportsNote
				}
			: {
					title: text.resolvedReportsTitle,
					description: text.resolvedReportsDescription,
					none: `${text.noResolvedReports} ${text.noResolvedReportsDescription}`,
					note: text.resolvedReportsNote
				}
	);

	function choose(report: MessageReport, decision: ReportDecision): void {
		if (decision !== 'removed') {
			void reports.settle(report, decision);
			return;
		}
		confirmDelete({
			title: text.removeReportedMessageTitle,
			description: text.removeReportedMessageDescription,
			confirm: { text: text.removeReportedMessage },
			cancel: { text: text.cancel },
			onConfirm: () => reports.settle(report, decision)
		});
	}

	onMount(() => void reports.load('pending'));
</script>

{#if reports.hasLoadFailed}<PageNotice icon={TriangleAlertIcon} title={text.reportsLoadFailed} />{/if}

<Tabs.Root bind:value={() => reports.chosenStatus, (wanted) => reports.show(wanted)}>
	<Tabs.List aria-label={text.reportStatus}>
		<Tabs.Trigger value="pending">{pendingTabLabel}</Tabs.Trigger>
		<Tabs.Trigger value="resolved">{text.resolvedReports}</Tabs.Trigger>
	</Tabs.List>
</Tabs.Root>

{#snippet continuation()}
	<Button variant="outline" disabled={reports.isReadingMore} onclick={() => void reports.readMore()}>{text.moreReports}</Button>
{/snippet}

<SettingsBlock title={words.title} description={words.description} footer={shown?.nextCursor ? continuation : undefined}>
	{#if !shown}
		{#if reports.hasLoadFailed}<SettingsNote>{text.reportsLoadFailed}</SettingsNote>
		{:else}<SettingsRow title={text.sections.reports} isPending />{/if}
	{:else if shown.reports.length === 0}
		<SettingsNote>{words.none}</SettingsNote>
	{:else}
		<div role="list" aria-label={words.title} class="divide-y">
			{#each shown.reports as report (report.id)}
				<ReportRow {report} isWorking={reports.isWorkingOn(report)} {choose} />
			{/each}
		</div>
	{/if}
	<SettingsNote>{words.note}</SettingsNote>
</SettingsBlock>
