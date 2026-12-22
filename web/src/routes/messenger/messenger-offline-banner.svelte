<script lang="ts">
	import MonitorOffIcon from '@lucide/svelte/icons/monitor-off';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let {
		isShowingSavedConversations,
		isReconnecting,
		reconnect
	}: {
		isShowingSavedConversations: boolean;
		isReconnecting: boolean;
		reconnect: () => void;
	} = $props();

	const text = createPageText(channelText);
</script>

<PageNotice
	icon={MonitorOffIcon}
	title={text.companyComputerOffline}
	detail={isShowingSavedConversations ? text.showingSavedConversations : text.conversationsNeedCompanyComputer}
	action={{ run: reconnect, isRunning: isReconnecting }}
/>
