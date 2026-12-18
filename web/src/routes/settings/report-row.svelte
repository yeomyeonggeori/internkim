<script lang="ts">
	import PersonNameCell from '$lib/components/person-name-cell.svelte';
	import * as Table from '$lib/components/ui/table';
	import type { MessageReport, ReportDecision } from '$lib/messenger/message-reports';
	import ReportActions from './report-actions.svelte';
	import ReportResult from './report-result.svelte';
	import ReportSummary from './report-summary.svelte';

	let {
		report,
		reportedName,
		dayFormat,
		isWorking,
		choose
	}: {
		report: MessageReport;
		reportedName: string;
		dayFormat: Intl.DateTimeFormat;
		isWorking: boolean;
		choose: (report: MessageReport, decision: ReportDecision) => void;
	} = $props();
</script>

<Table.Row>
	<Table.Cell class="align-top"><ReportSummary {report} /></Table.Cell>
	<Table.Cell class="align-top">
		{#if report.reported === null && report.reportedKind !== 'agent'}
			<span class="text-muted-foreground">{reportedName}</span>
		{:else}
			<PersonNameCell name={reportedName} personID={report.reported?.memberID} />
		{/if}
	</Table.Cell>
	<Table.Cell class="align-top"><PersonNameCell name={report.reporter.name} personID={report.reporter.memberID} /></Table.Cell>
	{#if report.resolvedAt === null}
		<Table.Cell class="align-top text-muted-foreground">{dayFormat.format(new Date(report.reportedAt))}</Table.Cell>
		<Table.Cell class="align-top"><ReportActions {report} {reportedName} {isWorking} {choose} /></Table.Cell>
	{:else}
		<Table.Cell class="align-top"><ReportResult {report} /></Table.Cell>
		<Table.Cell class="align-top">
			<span class="grid gap-0.5">
				<span>{report.resolvedBy?.name ?? '—'}</span>
				<span class="text-muted-foreground">{dayFormat.format(new Date(report.resolvedAt))}</span>
			</span>
		</Table.Cell>
	{/if}
</Table.Row>
