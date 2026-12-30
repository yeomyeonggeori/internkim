<script lang="ts">
	import AgentSessionSheet from '$lib/components/agent-session-sheet.svelte';
	import { ensureAgentConversation } from '$lib/components/channel/channel-api';
	import ChannelComposer, { type OutgoingMessage } from '$lib/components/channel/channel-composer.svelte';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { agentQuestion } from '$lib/messenger/agent-question.svelte';
	import { isAgentDirectMessage } from '$lib/messenger/agent-direct-message';
	import { conversationList } from '$lib/messenger/conversation-list.svelte';
	import { temporarySessions } from '$lib/messenger/temporary-sessions.svelte';
	import { pageComposer } from '$lib/components/page-composer.svelte';
	import { toast } from 'svelte-sonner';

	type AskedSession = { channelID: string; title: string; askedAt: number };

	let { isShown }: { isShown: boolean } = $props();

	const text = createPageText(appShellText);
	const isMobile = new IsMobile();
	let isAsking = $state(false);
	let askedSession = $state<AskedSession | undefined>(undefined);
	let isSessionSheetOpen = $state(false);

	const placeholder = $derived(pageComposer.direction?.placeholder ?? text.askAgent);
	const draftKey = $derived(
		pageComposer.direction && 'draftKey' in pageComposer.direction ? pageComposer.direction.draftKey : 'ask-agent'
	);
	const agentConversationID = $derived(conversationList.conversations.find(isAgentDirectMessage)?.id);

	$effect(() => {
		if (agentConversationID) void temporarySessions.endLeftOvers(agentConversationID);
	});

	function send(message: OutgoingMessage): Promise<void> {
		const direction = pageComposer.direction;
		return direction ? direction.send(message) : askInSheet(message);
	}

	function firstLineOf(message: OutgoingMessage): string {
		return message.text.trim().split('\n')[0] ?? '';
	}

	async function askInSheet(message: OutgoingMessage): Promise<void> {
		isAsking = true;
		try {
			const channelID = await ensureAgentConversation();
			agentQuestion.ask(channelID, { ...message, isTemporary: true });
			askedSession = { channelID, title: firstLineOf(message), askedAt: Date.now() };
			isSessionSheetOpen = true;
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
	<div class="pointer-events-auto">
		<ChannelComposer
			name="ask-agent"
			{placeholder}
			participants={pageComposer.direction?.participants ?? []}
			isGroup={pageComposer.direction?.isGroup ?? false}
			disabled={pageComposer.direction?.disabled ?? false}
			isSending={pageComposer.direction ? (pageComposer.direction.isSending ?? false) : isAsking}
			editing={pageComposer.direction?.editing}
			{draftKey}
			hearsRequester={isShown && isMobile.current && (pageComposer.direction?.hearsRequester ?? true)}
			onSend={send}
			onSaveEdit={pageComposer.direction?.onSaveEdit}
			onCancelEdit={pageComposer.direction?.onCancelEdit}
			onTyping={pageComposer.direction?.onTyping}
			onCapture={pageComposer.direction?.onCapture}
			isStoppable={pageComposer.direction?.isStoppable}
			onStop={pageComposer.direction?.stop}
		/>
	</div>
</div>

{#if askedSession}
	{#key askedSession.askedAt}
		<AgentSessionSheet bind:open={isSessionSheetOpen} channelID={askedSession.channelID} title={askedSession.title} />
	{/key}
{/if}

<style>
	.app-ask-agent-dock {
		bottom: calc(var(--app-viewport-bottom, 0px) + var(--app-viewport-safe-bottom, var(--app-tab-bar-safe-bottom)) + var(--app-mobile-nav-height));
	}
</style>
