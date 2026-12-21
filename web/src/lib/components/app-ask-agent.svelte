<script lang="ts">
	import { goto } from '$app/navigation';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { ensureAgentConversation } from '$lib/components/channel/channel-api';
	import * as InputGroup from '$lib/components/ui/input-group/index.js';
	import { Kbd } from '$lib/components/ui/kbd';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { agentQuestion } from '$lib/messenger/agent-question.svelte';
	import { cn } from '$lib/utils';
	import GlassesIcon from '@lucide/svelte/icons/glasses';
	import { toast } from 'svelte-sonner';

	let { class: className = '', showsShortcut = false }: { class?: string; showsShortcut?: boolean } = $props();

	const text = createPageText(appShellText);
	let question = $state('');
	let isAsking = $state(false);

	async function ask(event: SubmitEvent) {
		event.preventDefault();
		if (isAsking) return;
		isAsking = true;
		try {
			const channelID = await ensureAgentConversation();
			const asked = question.trim();
			if (asked) agentQuestion.ask(channelID, { text: asked, attachments: [], mentions: { externalIDs: [], isEveryone: false } });
			question = '';
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
			await goto(`${appNavigation.link('/messenger/')}?channel=${encodeURIComponent(channelID)}`);
		} catch (failure) {
			console.warn('the question did not reach the agent', failure);
			toast.error(text.askAgentFailed);
		} finally {
			isAsking = false;
		}
	}
</script>

<form class={cn('min-w-0', className)} onsubmit={ask}>
	<InputGroup.Root class="h-9 rounded-xl">
		<InputGroup.Addon><GlassesIcon /></InputGroup.Addon>
		<InputGroup.Input data-ask-agent bind:value={question} placeholder={text.askAgent} aria-label={text.askAgent} enterkeyhint="send" disabled={isAsking} class="text-center placeholder:text-center focus:text-left focus:placeholder:text-left" />
		{#if showsShortcut}
			<InputGroup.Addon align="inline-end" class="[&>kbd]:rounded-md"><Kbd>/</Kbd></InputGroup.Addon>
		{/if}
	</InputGroup.Root>
</form>
