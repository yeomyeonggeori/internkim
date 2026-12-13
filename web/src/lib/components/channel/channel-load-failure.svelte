<script lang="ts">
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import * as Empty from '$lib/components/ui/empty/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { title, retry, class: className }: { title: string; retry: () => unknown; class?: string } = $props();

	const text = createPageText(channelText);
</script>

<Empty.Root class={className}>
	<Empty.Header>
		<Empty.Media variant="icon"><CircleAlertIcon aria-hidden="true" /></Empty.Media>
		<Empty.Title role="alert">{title}</Empty.Title>
		<Empty.Description>{text.unavailableDescription}</Empty.Description>
	</Empty.Header>
	<Empty.Content>
		<RefreshButton variant="outline" size="sm" label={text.retry} refresh={retry} showsLabel />
	</Empty.Content>
</Empty.Root>
