<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MessageReport } from '$lib/messenger/message-reports';
	import { companySettingsText } from './text';

	let { report }: { report: MessageReport } = $props();

	const text = createPageText(companySettingsText);
	const result = $derived(report.reportedKind === 'member' ? 'acknowledged' : (report.resolution ?? 'dismissed'));
</script>

<Badge variant={result === 'removed' ? 'destructive' : 'secondary'}>{text.reportResults[result]}</Badge>
