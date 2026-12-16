<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import VideoIcon from '@lucide/svelte/icons/video';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { CallRefused, startCall } from '$lib/calls/call-api';
	import { callPathOf } from '$lib/calls/call-link';
	import { sendChannelMessage } from '$lib/components/channel/channel-api';
	import { callText } from '$lib/i18n/call-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { conversationID }: { conversationID: string } = $props();

	const text = createPageText(callText);
	let isStarting = $state(false);

	async function postInvite(path: string): Promise<void> {
		const invite = text.invite.replace('{link}', new URL(path, location.origin).href);
		await sendChannelMessage(invite, [], conversationID, undefined, undefined, {
			sendID: crypto.randomUUID(),
			sentAt: new Date().toISOString()
		});
	}

	function startFailureNotice(failure: unknown): string {
		return failure instanceof CallRefused && failure.status === 402 ? text.unpaidTitle : text.startFailed;
	}

	async function start(): Promise<void> {
		isStarting = true;
		try {
			const path = callPathOf(page.url.pathname, await startCall());
			await postInvite(path);
			await goto(path);
		} catch (failure) {
			console.warn('a call was not started', failure);
			toast.error(startFailureNotice(failure));
		} finally {
			isStarting = false;
		}
	}
</script>

<TooltipIconButton label={text.startCall} variant="ghost" size="icon-sm" class="shrink-0" disabled={isStarting} onclick={start}>
	<VideoIcon />
</TooltipIconButton>
