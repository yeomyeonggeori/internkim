<script lang="ts">
	import { goto } from '$app/navigation';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { floatingBubbleMotion } from '$lib/components/channel/bubble-arrival';
	import ChannelTextBubble from '$lib/components/channel/channel-text-bubble.svelte';
	import LiveWorkBubble from '$lib/components/channel/live-work-bubble.svelte';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { agentReplyBubble } from '$lib/messenger/agent-reply-bubble.svelte';

	const text = createPageText(channelText);
	const view = $derived(agentReplyBubble.view);

	function openSession(rootID: string): void {
		agentReplyBubble.dismiss();
		void goto(appNavigation.link(`/assistant/?session=${encodeURIComponent(rootID)}`));
	}
</script>

{#if view && agentReplyBubble.session}
	{@const rootID = agentReplyBubble.session.rootID}
	{#key rootID}
		<button
			type="button"
			in:floatingBubbleMotion
			out:floatingBubbleMotion
			onclick={() => openSession(rootID)}
			class="agent-reply-bubble pointer-events-none flex w-full px-3 text-left"
		>
			{#if view.kind === 'reply'}
				<ChannelTextBubble mine={false} source={view.message.text} isShortened />
			{:else}
				<LiveWorkBubble steps={view.steps} label={text.working} />
			{/if}
		</button>
	{/key}
{/if}

<style>
	.agent-reply-bubble :global([data-slot='bubble-content']) {
		pointer-events: auto;
		cursor: pointer;
	}
	.agent-reply-bubble :global([data-slot='bubble-content'] *) {
		pointer-events: none;
	}
</style>
