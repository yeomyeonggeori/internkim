<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MessageReport } from '$lib/messenger/message-reports';
	import { channelText } from '$lib/i18n/channel-text';
	import { companySettingsText } from './text';

	let { report }: { report: MessageReport } = $props();

	const text = createPageText(companySettingsText);
	const reporterText = createPageText(channelText);
	const quoted = $derived(report.reportedKind === 'member' ? text.reportedMemberSummary : (report.messageText ?? ''));
</script>

<div class="grid min-w-0 gap-1.5 whitespace-normal">
	<span class="flex flex-wrap items-center gap-2">
		<Badge variant="outline">{text.reportKinds[report.reportedKind]}</Badge>
		<span class="font-semibold">{reporterText.reportReasons[report.reason]}</span>
	</span>
	{#if quoted}<span class="break-words text-foreground/80">{quoted}</span>{/if}
	{#if report.comment}
		<span class="text-[13px] text-muted-foreground">{text.reporterComment.replace('{comment}', report.comment)}</span>
	{/if}
</div>
