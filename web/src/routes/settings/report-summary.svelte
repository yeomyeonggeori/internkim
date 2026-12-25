<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import * as Item from '$lib/components/ui/item';
	import { channelText } from '$lib/i18n/channel-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MessageReport } from '$lib/messenger/message-reports';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { withName } from './name-with-particle';
	import { shortDay } from './short-day';
	import { companySettingsText } from './text';

	let { report, reportedName }: { report: MessageReport; reportedName: string } = $props();

	const text = createPageText(companySettingsText);
	const reporterText = createPageText(channelText);

	const reason = $derived(reporterText.reportReasons[report.reason]);
	const quoted = $derived(report.messageText ? `“${report.messageText}”` : '');
	const headline = $derived(report.reportedKind === 'member' ? text.reportedMemberSummary : quoted || reason);
	const whatWasReported = $derived.by(() => {
		if (report.reportedKind === 'agent') return '';
		return withName(report.reportedKind === 'member' ? text.reportAbout : text.reportSentBy, reportedName);
	});
	const handling = $derived.by(() => {
		if (report.resolvedAt === null) return [];
		const handler = report.resolvedBy ? displayPersonName(report.resolvedBy.name) : text.memberWhoLeft;
		return [withName(text.reportHandledBy, handler), shortDay(report.resolvedAt, currentLocale.value)];
	});
	const facts = $derived(
		[
			headline === reason ? '' : reason,
			whatWasReported,
			withName(text.reportMadeBy, displayPersonName(report.reporter.name)),
			shortDay(report.reportedAt, currentLocale.value),
			...handling
		].filter(Boolean)
	);
</script>

<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
	<Badge variant="outline">{text.reportKinds[report.reportedKind]}</Badge>
	<Item.Title class="line-clamp-none min-w-0 leading-5 wrap-anywhere">{headline}</Item.Title>
</div>
<Item.Description class="line-clamp-none text-[13px] leading-4.5 text-pretty wrap-anywhere">
	{#each facts as fact, index (index)}{index > 0 ? ' · ' : ''}<span class="inline-block max-w-full">{fact}</span>{/each}
	{#if report.comment}<span class="block">{text.reporterComment.replace('{comment}', report.comment)}</span>{/if}
</Item.Description>
