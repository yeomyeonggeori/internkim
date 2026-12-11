<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import type { ChannelSummary } from '$lib/components/channel/channel-api';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { MessengerRefusal, leaveChannel } from '$lib/messenger/messenger-api';
	import { toast } from 'svelte-sonner';

	let {
		open = $bindable(false),
		channel,
		onLeaving,
		onFailed
	}: {
		open?: boolean;
		channel: ChannelSummary | null;
		onLeaving: (channelID: string) => void;
		onFailed: (channelID: string) => void;
	} = $props();

	const text = createPageText(channelText);

	function failureMessage(failure: unknown): string {
		if (failure instanceof MessengerRefusal && failure.reason === 'last-owner') return text.lastOwnerCannotLeave;
		return text.leaveChannelFailed;
	}

	async function leave() {
		if (!channel) return;
		const { id } = channel;
		open = false;
		onLeaving(id);
		const toastID = toast.loading(text.leavingChannel);
		try {
			await leaveChannel(id);
			toast.success(text.leftChannel, { id: toastID });
		} catch (failure) {
			console.warn('the channel was not left', failure);
			toast.error(failureMessage(failure), { id: toastID });
			onFailed(id);
		}
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.leaveChannelTitle.replace('{name}', channel?.name ?? '')}</AlertDialog.Title>
			<AlertDialog.Description>{text.leaveChannelDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={leave}>{text.leaveChannel}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
