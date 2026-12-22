<script lang="ts">
	import { page } from '$app/state';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import Channel from '$lib/components/channel/channel.svelte';
	import type { OutgoingMessage } from '$lib/components/channel/channel-composer.svelte';
	import { createConversationReading } from '$lib/messenger/conversation-reading';
	import { messengerUnread } from '$lib/messenger/unread-total.svelte';
	import { givenNameOf } from '$lib/person-name';

	let {
		channelID,
		sessionRootID = $bindable(null),
		isAgentWorkingInSession = $bindable(false),
		isComposerOutsideOnPhone = false,
		showsDates = true,
		composerPlaceholder
	}: {
		channelID: string | undefined;
		sessionRootID?: string | null;
		isAgentWorkingInSession?: boolean;
		isComposerOutsideOnPhone?: boolean;
		showsDates?: boolean;
		composerPlaceholder?: string;
	} = $props();

	const { readThrough } = createConversationReading(messengerUnread.showReadThrough);
	let channel = $state<Channel | null>(null);

	export async function sendFromOutside(message: OutgoingMessage): Promise<void> {
		await channel?.sendFromOutside(message);
	}

	export function stopSessionWork(): void {
		void channel?.stopSessionWork();
	}
</script>

<Channel
	bind:this={channel}
	channelId={channelID}
	isAwaitingChannel={channelID === undefined}
	currentUserEmail={page.data.session?.authenticated ? page.data.session.email : ''}
	threadLayout="focus"
	greetingName={givenNameOf(appNavigation.userName)}
	isSessionView
	{isComposerOutsideOnPhone}
	{showsDates}
	{composerPlaceholder}
	bind:sessionRootID
	bind:isAgentWorkingInSession
	onReadThrough={(messageID, threadRootID, readChannelID) => readThrough(readChannelID, messageID, threadRootID)}
/>
