<script lang="ts">
	import AgentReplyBubble from '$lib/components/agent-reply-bubble.svelte';
	import { ensureAgentConversation } from '$lib/components/channel/channel-api';
	import ChannelComposer, { type OutgoingMessage } from '$lib/components/channel/channel-composer.svelte';
	import { sendToSession } from '$lib/components/channel/send-to-session';
	import { sessionToContinue } from '$lib/messenger/agent-reply-follow';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { agentReplyBubble } from '$lib/messenger/agent-reply-bubble.svelte';
	import { pageComposer } from '$lib/components/page-composer.svelte';
	import { toast } from 'svelte-sonner';

	let { isShown }: { isShown: boolean } = $props();

	const text = createPageText(appShellText);
	let isAsking = $state(false);

	const placeholder = $derived(pageComposer.direction?.placeholder ?? text.askAgent);

	$effect(() => {
		if (pageComposer.direction) agentReplyBubble.dismiss();
	});

	function send(message: OutgoingMessage): Promise<void> {
		const direction = pageComposer.direction;
		return direction ? direction.send(message) : askWithoutLeaving(message);
	}

	async function askWithoutLeaving(message: OutgoingMessage): Promise<void> {
		isAsking = true;
		try {
			const continued = sessionToContinue(agentReplyBubble.session);
			const channelID = continued?.channelID ?? (await ensureAgentConversation());
			const session = await sendToSession(channelID, message, continued?.rootID);
			if (session) agentReplyBubble.follow(session);
		} catch (failure) {
			console.warn('the question did not reach the agent', failure);
			toast.error(text.askAgentFailed);
			throw failure;
		} finally {
			isAsking = false;
		}
	}
</script>

<div class="app-ask-agent-dock pointer-events-none fixed inset-x-0 z-30 sm:hidden" hidden={!isShown} inert={!isShown}>
	{#if !pageComposer.direction}
		<div class="absolute inset-x-0 bottom-full">
			<AgentReplyBubble />
		</div>
	{/if}
	<div class="pointer-events-auto">
		<ChannelComposer
			name="ask-agent"
			{placeholder}
			participants={[]}
			isGroup={false}
			isSending={isAsking}
			draftKey="ask-agent"
			onSend={send}
			isStoppable={pageComposer.direction?.isStoppable}
			onStop={pageComposer.direction?.stop}
		/>
	</div>
</div>

<style>
	.app-ask-agent-dock {
		bottom: calc(var(--app-viewport-bottom, 0px) + var(--app-viewport-safe-bottom, var(--app-safe-bottom)) + var(--app-mobile-nav-height));
	}
</style>
