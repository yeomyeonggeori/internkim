<script lang="ts">
	import { goto } from '$app/navigation';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { ensureAgentConversation } from '$lib/components/channel/channel-api';
	import { filesChosenIn } from '$lib/components/channel/channel-attachments';
	import { PendingAttachments } from '$lib/components/channel/composer-pending-attachments.svelte';
	import PendingAttachmentList from '$lib/components/channel/pending-attachment-list.svelte';
	import VoiceButton from '$lib/components/channel/voice-button.svelte';
	import VoiceRecording from '$lib/components/channel/voice-recording.svelte';
	import * as InputGroup from '$lib/components/ui/input-group/index.js';
	import { Kbd } from '$lib/components/ui/kbd';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { agentQuestion } from '$lib/messenger/agent-question.svelte';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { cn } from '$lib/utils';
	import { spokenInto } from '$lib/voice/spoken-draft';
	import { VoiceInput } from '$lib/voice/voice-input.svelte';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import { onDestroy, tick } from 'svelte';
	import { toast } from 'svelte-sonner';

	let { class: className = '', showsShortcut = false }: { class?: string; showsShortcut?: boolean } = $props();

	const text = createPageText(appShellText);
	const composerText = createPageText(channelText);
	const pendingAttachments = new PendingAttachments();
	const voice = new VoiceInput(hear);
	const isMobile = new IsMobile();
	let question = $state('');
	let holdsTranscribedWords = false;
	let isAsking = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);
	let questionInput = $state<HTMLElement | null>(null);

	const hasContent = $derived(question.trim() !== '' || pendingAttachments.items.length > 0);
	const canSend = $derived(!isAsking && hasContent && pendingAttachments.isReady);

	async function attach(event: Event): Promise<void> {
		const files = filesChosenIn(event);
		questionInput?.focus();
		await pendingAttachments.add(files);
	}

	async function hear(spoken: string): Promise<void> {
		const isWholeQuestion = !hasContent;
		question = spokenInto(question, spoken);
		holdsTranscribedWords = true;
		await tick();
		if (isWholeQuestion) void ask(true);
		else questionInput?.focus();
	}

	$effect(() => {
		if (!isMobile.current) return voice.watch();
	});
	onDestroy(() => pendingAttachments.clear());

	function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		return ask(false);
	}

	async function ask(isSpoken: boolean): Promise<void> {
		if (isAsking || !pendingAttachments.isReady) return;
		isAsking = true;
		try {
			const channelID = await ensureAgentConversation();
			const asked = question.trim();
			const attachments = pendingAttachments.outgoing;
			if (asked || attachments.length > 0) agentQuestion.ask(channelID, { text: asked, attachments, mentions: { externalIDs: [], isEveryone: false }, isSpoken, isTranscribed: holdsTranscribedWords });
			question = '';
			holdsTranscribedWords = false;
			pendingAttachments.clear();
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
			await goto(appNavigation.link('/assistant/'));
		} catch (failure) {
			console.warn('the question did not reach the agent', failure);
			toast.error(text.askAgentFailed);
		} finally {
			isAsking = false;
		}
	}
</script>

<form data-ask-agent-form class={cn('relative min-w-0', className)} onsubmit={submit}>
	<input bind:this={fileInput} type="file" multiple class="hidden" onchange={attach} />
	<InputGroup.Root class="h-9 rounded-xl">
		<InputGroup.Addon class="pl-[5px] has-[>button]:ml-0">
			<InputGroup.Button variant="ghost" size="icon-xs" aria-label={composerText.addAttachment} disabled={isAsking} onclick={() => fileInput?.click()}>
				<PaperclipIcon />
			</InputGroup.Button>
		</InputGroup.Addon>
		<InputGroup.Input bind:ref={questionInput} data-ask-agent bind:value={question} placeholder={text.askAgent} aria-label={text.askAgent} enterkeyhint="send" disabled={isAsking} />
		<InputGroup.Addon align="inline-end" class="gap-1 pr-[5px] [--voice-button-size:1.5rem] has-[>button]:mr-0 has-[>kbd]:mr-0 [&>kbd]:size-6 [&>kbd]:rounded-md">
			{#if voice.state !== 'unavailable'}
				<VoiceButton {voice} label={composerText.askByVoice} disabled={isAsking} />
			{/if}
			{#if canSend}
				<InputGroup.Button type="submit" variant="default" size="icon-xs" aria-label={composerText.send}><ArrowUpIcon /></InputGroup.Button>
			{:else if showsShortcut}
				<Kbd>/</Kbd>
			{/if}
		</InputGroup.Addon>
		{#if voice.isListening}<VoiceRecording {voice} sendsAtOnce={!hasContent} class="inset-0 px-[5px] [--voice-button-size:1.5rem]" />{/if}
	</InputGroup.Root>
	{#if pendingAttachments.items.length > 0}
		<div class="absolute inset-x-0 top-full z-(--layer-panel) mt-2 rounded-xl border bg-popover p-2 shadow-lg">
			<PendingAttachmentList {pendingAttachments} />
		</div>
	{/if}
</form>
