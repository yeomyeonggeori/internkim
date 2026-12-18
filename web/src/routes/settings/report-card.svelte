<script lang="ts">
	import * as Card from '$lib/components/ui/card';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MessageReport, ReportDecision } from '$lib/messenger/message-reports';
	import ReportActions from './report-actions.svelte';
	import ReportResult from './report-result.svelte';
	import ReportSummary from './report-summary.svelte';
	import { companySettingsText } from './text';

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

	const text = createPageText(companySettingsText);
</script>

<Card.Root size="sm">
	<Card.Content class="grid gap-3 text-sm">
		<ReportSummary {report} />
		<p class="text-[13px] text-muted-foreground">
			{text.reportedPerson} <span class="text-foreground">{reportedName}</span> · {text.reporterPerson}
			<span class="text-foreground">{report.reporter.name}</span>
		</p>
		{#if report.resolvedAt === null}
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span class="text-[13px] text-muted-foreground">{dayFormat.format(new Date(report.reportedAt))}</span>
				<ReportActions {report} {reportedName} {isWorking} {choose} />
			</div>
		{:else}
			<div class="flex flex-wrap items-center justify-between gap-2">
				<ReportResult {report} />
				<span class="text-[13px] text-muted-foreground">{report.resolvedBy?.name ?? '—'} · {dayFormat.format(new Date(report.resolvedAt))}</span>
			</div>
		{/if}
	</Card.Content>
</Card.Root>
