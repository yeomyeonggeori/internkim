<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import VideoIcon from '@lucide/svelte/icons/video';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { MeetingRefused, startMeeting } from '$lib/meetings/meeting-api';
	import { meetingPathOf } from '$lib/meetings/meeting-link';
	import { sendChannelMessage } from '$lib/components/channel/channel-api';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { conversationID }: { conversationID: string } = $props();

	const text = createPageText(meetingText);
	let isStarting = $state(false);

	async function postInvite(path: string): Promise<void> {
		const invite = text.invite.replace('{link}', new URL(path, location.origin).href);
		await sendChannelMessage(invite, [], conversationID, undefined, undefined, {
			sendID: crypto.randomUUID(),
			sentAt: new Date().toISOString()
		});
	}

	function startFailureNotice(failure: unknown): string {
		return failure instanceof MeetingRefused && failure.status === 402 ? text.unpaidTitle : text.startFailed;
	}

	async function start(): Promise<void> {
		isStarting = true;
		try {
			const path = meetingPathOf(page.url.pathname, await startMeeting());
			await postInvite(path);
			await goto(path);
		} catch (failure) {
			console.warn('a meeting was not started', failure);
			toast.error(startFailureNotice(failure));
		} finally {
			isStarting = false;
		}
	}
</script>

<TooltipIconButton label={text.startMeeting} variant="ghost" size="icon-sm" class="shrink-0" disabled={isStarting} onclick={start}>
	<VideoIcon />
</TooltipIconButton>
