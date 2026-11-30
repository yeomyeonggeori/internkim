<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import type { ChannelSummary } from '$lib/components/channel/channel-api';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { archiveChannel } from '$lib/messenger/messenger-api';
	import { toast } from 'svelte-sonner';

	let {
		open = $bindable(false),
		channel,
		onArchived
	}: {
		open?: boolean;
		channel: ChannelSummary | null;
		onArchived: (channelID: string) => void;
	} = $props();

	const text = createPageText(channelText);

	let isArchiving = $state(false);

	async function archive() {
		if (!channel) return;
		const archived = channel;
		isArchiving = true;
		try {
			await archiveChannel(archived.id);
			open = false;
			toast.success(text.channelArchived.replace('{name}', archived.name));
			onArchived(archived.id);
		} catch (failure) {
			open = false;
			console.error('a channel was not archived', { channelID: archived.id, failure });
			toast.error(text.archiveChannelFailed);
		} finally {
			isArchiving = false;
		}
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.archiveChannelTitle.replace('{name}', channel?.name ?? '')}</AlertDialog.Title>
			<AlertDialog.Description>{text.archiveChannelDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={isArchiving}>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action disabled={isArchiving} onclick={archive}>{text.archiveChannel}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
