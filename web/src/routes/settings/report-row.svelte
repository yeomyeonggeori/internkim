<script lang="ts">
	import * as Item from '$lib/components/ui/item';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MessageReport, ReportDecision } from '$lib/messenger/message-reports';
	import { agentName } from '$lib/messenger/messenger-people';
	import { displayPersonName } from '$lib/person-name.svelte';
	import ReportActions from './report-actions.svelte';
	import ReportResult from './report-result.svelte';
	import ReportSummary from './report-summary.svelte';
	import { companySettingsText } from './text';

	let {
		report,
		isWorking,
		choose
	}: {
		report: MessageReport;
		isWorking: boolean;
		choose: (report: MessageReport, decision: ReportDecision) => void;
	} = $props();

	const text = createPageText(companySettingsText);
	const reportedName = $derived.by(() => {
		if (report.reportedKind === 'agent') return agentName();
		return report.reported ? displayPersonName(report.reported.name) : text.memberWhoLeft;
	});
</script>

<Item.Root role="listitem" class="min-h-15 gap-x-6 gap-y-2.5 rounded-none border-x-0 border-t-0 border-border px-4 py-3 break-keep last:border-b-0">
	<Item.Content class="min-w-0 flex-[999_1_260px] gap-0.5"><ReportSummary {report} {reportedName} /></Item.Content>
	<Item.Actions class="ml-auto max-w-full flex-none justify-end">
		{#if report.resolvedAt === null}<ReportActions {report} {reportedName} {isWorking} {choose} />
		{:else}<ReportResult {report} />{/if}
	</Item.Actions>
</Item.Root>
