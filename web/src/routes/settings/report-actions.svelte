<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MessageReport, ReportDecision } from '$lib/messenger/message-reports';
	import { decisionsFor } from './report-decisions';
	import { companySettingsText } from './text';

	let {
		report,
		reportedName,
		isWorking,
		choose
	}: {
		report: MessageReport;
		reportedName: string;
		isWorking: boolean;
		choose: (report: MessageReport, decision: ReportDecision) => void;
	} = $props();

	const text = createPageText(companySettingsText);
	const labels = $derived({ removed: text.removeReportedMessage, dismissed: text.dismissReport, acknowledged: text.acknowledgeReport });
</script>

<div class="flex flex-wrap gap-1.5">
	{#each decisionsFor(report) as decision (decision)}
		<Button
			variant={decision === 'removed' ? 'destructive' : 'outline'}
			size="sm"
			aria-label={text.reportActionOn
				.replace('{action}', labels[decision])
				.replace('{name}', reportedName)
				.replace('{kind}', text.reportKinds[report.reportedKind])}
			disabled={isWorking}
			onclick={() => choose(report, decision)}
		>
			{labels[decision]}
		</Button>
	{/each}
</div>
