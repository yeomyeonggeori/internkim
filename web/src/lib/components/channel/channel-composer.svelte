<script lang="ts" module>
	import type { ChannelOutgoingAttachment } from './channel-api';
	import type { DraftMentions } from '$lib/messenger/mention-draft';

	export type OutgoingMessage = {
		text: string;
		attachments: ChannelOutgoingAttachment[];
		mentions: DraftMentions;
		isTemporary?: boolean;
		isSpoken?: boolean;
		isTranscribed?: boolean;
	};
</script>

<script lang="ts">
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import ComposerFormatButtons from './composer-format-buttons.svelte';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import * as InputGroup from '$lib/components/ui/input-group/index.js';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Toggle } from '$lib/components/ui/toggle/index.js';
	import MentionPopup from './mention-popup.svelte';
	import EmojiPicker from './emoji-picker.svelte';
	import ComposerFormatToolbar from './composer-format-toolbar.svelte';
	import ComposerEditor from './composer-editor.svelte';
	import ComposerEditBanner from './composer-edit-banner.svelte';
	import { iconSwap } from '$lib/components/icon-swap';
	import VoiceButton from './voice-button.svelte';
	import VoiceRecording from './voice-recording.svelte';
	import { spokenInto } from '$lib/voice/spoken-draft';
	import { VoiceInput } from '$lib/voice/voice-input.svelte';
	import { ComposerMessageEdit, type MessageEditTarget, type StashedDraft } from './composer-message-edit.svelte';
	import { keepComposerDraft, readComposerDraft } from './composer-draft-storage';
	import type { EditOutcome } from './message-edit';
	import type { ComposerFormat } from './composer-formatting';
	import { canChangeMessages } from './channel-api';
	import { filesChosenIn } from './channel-attachments';
	import { PendingAttachments } from './composer-pending-attachments.svelte';
	import PendingAttachmentList from './pending-attachment-list.svelte';
	import { openOnceKeyboardDismissed } from './keyboard-dismissal';
	import { ignoreTapBesideButton } from './tap-beside-button';
	import type { MentionCandidate, MentionPerson } from '$lib/messenger/mention-candidates';
	import { mentionKeyAction } from '$lib/messenger/mention-draft';
	import { createMentionPicker } from '$lib/messenger/mention-picker.svelte';
	import { isFormatToolbarShown, rememberFormatToolbarShown } from '$lib/messenger/format-toolbar-visibility';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import AtSignIcon from '@lucide/svelte/icons/at-sign';
	import CaseSensitiveIcon from '@lucide/svelte/icons/case-sensitive';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CropIcon from '@lucide/svelte/icons/crop';
	import SmilePlusIcon from '@lucide/svelte/icons/smile-plus';
	import { feelHaptic } from '$lib/native-shell/haptics';
	import { hideKeyboardAccessoryBarInside } from '$lib/native-shell/keyboard-accessory-bar';
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';

	let {
		name,
		placeholder,
		participants,
		isGroup,
		disabled = false,
		isSending = false,
		editing,
		draftKey,
		onSend,
		onSaveEdit,
		onCancelEdit,
		onTyping,
		onCapture,
		hearsRequester = false,
		isStoppable = false,
		onStop
	}: {
		name: string;
		placeholder: string;
		participants: MentionPerson[];
		isGroup: boolean;
		disabled?: boolean;
		isSending?: boolean;
		editing?: MessageEditTarget;
		draftKey?: string;
		onSend: (outgoing: OutgoingMessage) => Promise<void>;
		onSaveEdit?: (text: string, mentions: DraftMentions) => Promise<EditOutcome>;
		onCancelEdit?: () => void;
		onTyping?: () => void;
		onCapture?: () => void;
		hearsRequester?: boolean;
		isStoppable?: boolean;
		onStop?: () => void;
	} = $props();

	const text = createPageText(channelText);
	const isMobile = new IsMobile(640);
	const typesOnTouchKeyboard = new MediaQuery('pointer: coarse');
	let showsSelectionFormatting = $state(false);
	let selectionAnchor = $state<HTMLElement | null>(null);
	let value = $state('');
	let holdsTranscribedWords = false;
	let composerEditor = $state<ComposerEditor | null>(null);
	let activeFormats = $state<ComposerFormat[]>([]);
	let isLocalSending = $state(false);
	let submitGeneration = 0;
	const isCurrentlySending = $derived(isSending || isLocalSending);
	let fileInput = $state<HTMLInputElement | null>(null);
	let form = $state<HTMLFormElement | null>(null);
	const pendingAttachments = new PendingAttachments();
	const messageEdit = new ComposerMessageEdit();
	const voice = new VoiceInput(hear);
	const hasContent = $derived(value.trim() !== '' || pendingAttachments.items.length > 0);
	const offersStop = $derived(isStoppable && onStop !== undefined && !hasContent);
	const canSend = $derived(!disabled && !isCurrentlySending && hasContent && pendingAttachments.isReady);

	let shownDraftKey: string | undefined = undefined;
	let showsFormatToolbar = $state(false);
	const formatToggleLabel = $derived(showsFormatToolbar ? text.hideFormatting : text.showFormatting);
	const canMention = $derived(canChangeMessages() && participants.length > 0);
	const mentions = createMentionPicker(() => participants, () => isGroup);
	const editorAriaAttributes = $derived<Record<string, string>>({
		role: 'combobox',
		'aria-label': placeholder,
		'aria-autocomplete': 'list',
		'aria-expanded': String(mentions.isOpen),
		'aria-controls': `mention-list-${name}`,
		enterkeyhint: typesOnTouchKeyboard.current ? 'enter' : 'send',
		...(mentions.isOpen ? { 'aria-activedescendant': `mention-row-${name}-${mentions.active}` } : {})
	});
	function pressSendOrStop(event: MouseEvent): void {
		feelHaptic('touch');
		if (!offersStop) return;
		event.preventDefault();
		onStop?.();
	}

	async function hear(spoken: string): Promise<void> {
		const isWholeMessage = !hasContent;
		value = spokenInto(value, spoken);
		holdsTranscribedWords = true;
		keepTypedDraft();
		await tick();
		if (!isWholeMessage) return composerEditor?.focus();
		void sendWritten(true);
	}

	export function clear(): void {
		submitGeneration += 1;
		isLocalSending = false;
		pendingAttachments.clear();
		messageEdit.forget();
		value = '';
		holdsTranscribedWords = false;
		mentions.forget();
		showsSelectionFormatting = false;
		selectionAnchor = null;
		activeFormats = [];
		composerEditor?.reset();
		showKeptDraft();
	}

	export function attach(files: File[]): Promise<void> {
		if (messageEdit.isEditing) return Promise.resolve();
		return pendingAttachments.add(files);
	}

	function followEditing(target: MessageEditTarget | undefined): void {
		if (target) return beginEditing(target);
		if (messageEdit.isEditing) showDraft(messageEdit.end());
	}

	function beginEditing(target: MessageEditTarget): void {
		if (messageEdit.isEditingMessage(target)) return;
		messageEdit.begin(target, typedDraft());
		showDraft(target);
		void tick().then(() => composerEditor?.focus());
	}

	function showDraft(draft: StashedDraft | MessageEditTarget): void {
		value = draft.text;
		holdsTranscribedWords = 'isTranscribed' in draft && draft.isTranscribed === true;
		mentions.forget();
		mentions.remember(draft.mentions);
	}

	function typedDraft(): StashedDraft {
		return { text: value, mentions: mentions.mentionsIn(value), isTranscribed: holdsTranscribedWords };
	}

	function showKeptDraft(): void {
		shownDraftKey = draftKey;
		const kept = draftKey === undefined ? undefined : readComposerDraft(draftKey);
		if (kept) return showDraft(kept);
		value = '';
		holdsTranscribedWords = false;
		mentions.forget();
	}

	function keepTypedDraft(): void {
		if (draftKey === undefined || messageEdit.isEditing) return;
		keepComposerDraft(draftKey, typedDraft());
	}

	function followDraftKey(nextKey: string | undefined): void {
		if (nextKey === shownDraftKey) return;
		const previousKey = shownDraftKey;
		if (messageEdit.isEditing) {
			shownDraftKey = nextKey;
			return;
		}
		if (previousKey === undefined && value.trim() !== '') {
			shownDraftKey = nextKey;
			keepTypedDraft();
			return;
		}
		if (previousKey !== undefined) {
			pendingAttachments.clear();
			showsSelectionFormatting = false;
			selectionAnchor = null;
			activeFormats = [];
		}
		showKeptDraft();
	}

	async function saveEdit(): Promise<void> {
		if (isCurrentlySending || !onSaveEdit) return;
		const trimmed = value.trim();
		const generation = submitGeneration;
		isLocalSending = true;
		await onSaveEdit(trimmed, mentions.mentionsIn(trimmed)).finally(() => {
			if (submitGeneration === generation) isLocalSending = false;
		});
	}

	function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		return sendWritten(false);
	}

	async function sendWritten(isSpoken: boolean): Promise<void> {
		if (messageEdit.isEditing) return saveEdit();
		const trimmed = value.trim();
		const attachments = pendingAttachments.outgoing;
		if ((!trimmed && attachments.length === 0) || !pendingAttachments.isReady || isCurrentlySending) return;
		const outgoingMentions = mentions.mentionsIn(trimmed);
		const isTranscribed = holdsTranscribedWords;
		const generation = submitGeneration;
		isLocalSending = true;
		value = '';
		holdsTranscribedWords = false;
		keepTypedDraft();
		mentions.forget();
		pendingAttachments.clear();
		showsSelectionFormatting = false;
		selectionAnchor = null;
		activeFormats = [];
		await onSend({ text: trimmed, attachments, mentions: outgoingMentions, isSpoken, isTranscribed })
			.catch(() => restoreUnsent(trimmed, attachments, isTranscribed))
			.finally(() => {
				if (submitGeneration === generation) isLocalSending = false;
			});
	}

	function restoreUnsent(unsentText: string, attachments: ChannelOutgoingAttachment[], isTranscribed: boolean): void {
		if (value !== '') return;
		value = unsentText;
		holdsTranscribedWords = isTranscribed;
		keepTypedDraft();
		void pendingAttachments.add(attachments.map(({ content, filename, contentType }) => new File([content], filename, { type: contentType })));
	}

	function chooseFilesOnPhone(): void {
		feelHaptic('touch');
		openOnceKeyboardDismissed(() => fileInput?.click());
	}

	function handleFilesSelected(event: Event): Promise<void> {
		return pendingAttachments.add(filesChosenIn(event));
	}

	function handleInput(): void {
		if (value.trim() === '') holdsTranscribedWords = false;
		refreshMentions();
		keepTypedDraft();
		if (value.trim() !== '' && !messageEdit.isEditing) onTyping?.();
	}

	function refreshMentions(): void {
		const before = composerEditor?.textBeforeCursor();
		if (!canMention || !before) return mentions.close();
		mentions.reopen(before.text, before.cursor);
	}

	function handleSelectionChange(): void {
		refreshMentions();
		offerSelectionFormatting();
	}

	function offerSelectionFormatting(): void {
		selectionAnchor = composerEditor?.personSelectionElement() ?? null;
		showsSelectionFormatting = isMobile.current && !disabled && selectionAnchor !== null;
	}

	function takeMention(candidate?: MentionCandidate): void {
		const before = composerEditor?.textBeforeCursor();
		if (!before) return;
		const written = mentions.take(before.cursor, candidate);
		if (written) composerEditor?.writeMention(written);
	}

	function format(chosen: ComposerFormat): void {
		composerEditor?.format(chosen, () => window.prompt(text.formatLinkAddress));
	}

	function insertEmoji(glyph: string): void {
		composerEditor?.insertText(glyph);
	}

	function startMention(): void {
		const before = composerEditor?.textBeforeCursor();
		if (!before) return;
		const needsSpace = before.cursor > 0 && !/\s/.test(before.text[before.cursor - 1]);
		composerEditor?.insertText(needsSpace ? ' @' : '@');
		refreshMentions();
	}

	function handledByMentions(event: KeyboardEvent): boolean {
		if (!mentions.isOpen) return false;
		const action = mentionKeyAction(event.key, event.isComposing);
		if (!action) return false;
		event.preventDefault();
		if (action === 'close') mentions.close();
		else if (action === 'down') mentions.moveBy(1);
		else if (action === 'up') mentions.moveBy(-1);
		else takeMention();
		return true;
	}

	function handledByEditing(event: KeyboardEvent): boolean {
		if (event.key !== 'Escape' || !messageEdit.isEditing) return false;
		event.preventDefault();
		event.stopPropagation();
		onCancelEdit?.();
		return true;
	}

	function handleKeydown(event: KeyboardEvent): boolean {
		if (handledByMentions(event)) return true;
		if (handledByEditing(event)) return true;
		if (event.key !== 'Enter' || event.shiftKey || event.isComposing || typesOnTouchKeyboard.current) return false;
		event.preventDefault();
		form?.requestSubmit();
		return true;
	}

	$effect(() => {
		if (hearsRequester) return voice.watch();
	});
	onMount(() => {
		showsFormatToolbar = isFormatToolbarShown();
	});
	$effect(() => {
		const nextKey = draftKey;
		untrack(() => followDraftKey(nextKey));
	});
	$effect(() => {
		const target = editing;
		untrack(() => followEditing(target));
	});
	onDestroy(() => pendingAttachments.clear());
</script>

<form bind:this={form} onsubmit={submit} use:hideKeyboardAccessoryBarInside class="channel-composer relative px-3 py-2 sm:p-3">
	<input bind:this={fileInput} type="file" multiple class="hidden" onchange={handleFilesSelected} />
	{#if mentions.isOpen}
		<MentionPopup
			{name}
			rows={mentions.rows}
			active={mentions.active}
			listLabel={text.mentionList}
			everyoneLabel={text.mentionEveryone}
			onPick={(candidate) => takeMention(candidate)}
		/>
	{/if}
	<InputGroup.Root class={['composer-input frosted-surface rounded-xl', messageEdit.isEditing && 'composer-input-editing']}>
		{#if messageEdit.original}
			<ComposerEditBanner originalText={messageEdit.original.text} onCancel={() => onCancelEdit?.()} />
		{:else if pendingAttachments.items.length > 0}
			<InputGroup.Addon align="block-start" class="composer-attachments">
				<PendingAttachmentList {pendingAttachments} />
			</InputGroup.Addon>
		{/if}
		<ComposerEditor
			bind:this={composerEditor}
			bind:value
			bind:activeFormats
			{placeholder}
			ariaAttributes={editorAriaAttributes}
			mentionLabels={() => mentions.labels}
			{disabled}
			acceptsDrop={!typesOnTouchKeyboard.current && !messageEdit.isEditing}
			onKeydown={handleKeydown}
			onInput={handleInput}
			onSelectionChange={handleSelectionChange}
			onCompositionEnd={offerSelectionFormatting}
			onBlur={() => mentions.close()}
			onPasteFiles={(files) => void attach(files)}
		/>
		{#if !messageEdit.isEditing}
			<InputGroup.Addon align="inline-start" class="composer-tools-start sm:hidden">
				<InputGroup.Button
					variant="ghost"
					size="icon-sm"
					aria-label={text.addAttachment}
					onclick={chooseFilesOnPhone}
					onmousedown={(event) => event.preventDefault()}
					{disabled}
				>
					<PaperclipIcon />
				</InputGroup.Button>
			</InputGroup.Addon>
		{/if}
		<InputGroup.Addon
			align="inline-end"
			class="composer-send-end sm:hidden"
			onmousedown={(event) => event.preventDefault()}
			ontouchend={ignoreTapBesideButton}
		>
			{@render sendButton('')}
		</InputGroup.Addon>
		{#if showsFormatToolbar && !isMobile.current}
			<ComposerFormatToolbar {disabled} {activeFormats} onFormat={format} />
		{/if}
		<InputGroup.Addon align="block-end" class="composer-actions hidden pt-1 sm:flex">
			<div class="composer-tools" role="group" aria-label={text.composerTools}>
				{#if canMention}
					<InputGroup.Button variant="ghost" size="icon-sm" aria-label={text.addMention} {disabled} onclick={() => void startMention()}>
						<AtSignIcon />
					</InputGroup.Button>
				{/if}
				{#if !messageEdit.isEditing}
					<InputGroup.Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label={text.addAttachment}
						onclick={() => fileInput?.click()}
						{disabled}
					>
						<PaperclipIcon />
					</InputGroup.Button>
				{/if}
				<EmojiPicker onPick={insertEmoji} side="top" align="start">
					{#snippet trigger({ props })}
						<InputGroup.Button {...props} variant="ghost" size="icon-sm" aria-label={text.addEmoji} {disabled}>
							<SmilePlusIcon />
						</InputGroup.Button>
					{/snippet}
				</EmojiPicker>
				{#if onCapture && !messageEdit.isEditing}
					<InputGroup.Button variant="ghost" size="icon-sm" aria-label={text.captureConversation} {disabled} onclick={onCapture}>
						<CropIcon />
					</InputGroup.Button>
				{/if}
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props })}
							<Toggle
								{...props}
								aria-label={formatToggleLabel}
								bind:pressed={showsFormatToolbar}
								onPressedChange={rememberFormatToolbarShown}
								{disabled}
							>
								<CaseSensitiveIcon />
							</Toggle>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content side="top">{formatToggleLabel}</Tooltip.Content>
				</Tooltip.Root>
			</div>
			{@render sendButton('ms-auto hidden sm:inline-flex')}
		</InputGroup.Addon>
		{#if voice.isListening}<VoiceRecording {voice} sendsAtOnce={!hasContent} class="composer-voice" />{/if}
	</InputGroup.Root>
	{#if isMobile.current}
		<span id={`composer-selection-help-${name}`} class="sr-only">{text.selectionFormattingHelp}</span>
		<Popover.Root bind:open={showsSelectionFormatting}>
			<Popover.Content
				customAnchor={selectionAnchor ?? undefined}
				side="top"
				align="center"
				trapFocus={false}
				role="dialog"
				aria-modal="false"
				aria-label={text.selectionFormatting}
				class="max-w-[calc(100vw-16px)] w-72"
				onOpenAutoFocus={(event) => event.preventDefault()}
				onCloseAutoFocus={(event) => event.preventDefault()}
				onEscapeKeydown={() => composerEditor?.focusSelection()}
			>
				<ComposerFormatButtons {disabled} {activeFormats} onFormat={format} onClear={() => composerEditor?.clearFormatting()} onPointerdown={(event) => event.preventDefault()} />
			</Popover.Content>
		</Popover.Root>
	{/if}
</form>

{#snippet sendButton(className: string)}
	{#if messageEdit.isEditing}
		{#if messageEdit.hasChanged(value)}
			<InputGroup.Button
				type="submit"
				variant="default"
				size="icon-sm"
				class={className}
				onclick={() => feelHaptic('touch')}
				onmousedown={(event) => event.preventDefault()}
				disabled={disabled || isCurrentlySending}
			>
				<CheckIcon />
				<span class="sr-only">{text.saveEdit}</span>
			</InputGroup.Button>
		{/if}
	{:else}
		{@const showsVoice = hearsRequester && voice.state !== 'unavailable'}
		{@const showsSend = offersStop || canSend}
		<span class={['send-row', className]}>
			{#if showsVoice}
				<span class="voice-place" data-beside-send={showsSend}>
					<VoiceButton {voice} label={text.askByVoice} disabled={disabled || isCurrentlySending} />
				</span>
			{/if}
			<span class="send-face" data-shown={showsSend} inert={!showsSend}>
				<InputGroup.Button
					type={offersStop ? 'button' : 'submit'}
					variant="default"
					size="icon-sm"
					aria-label={offersStop ? text.stop : text.send}
					onclick={pressSendOrStop}
					onmousedown={(event) => event.preventDefault()}
					disabled={offersStop ? disabled : !canSend}
				>
					<span class="grid place-items-center">
						{#key offersStop}
							<span class="col-start-1 row-start-1" transition:iconSwap>
								{#if offersStop}
									<span class="stop-mark" data-stop-mark></span>
								{:else}
									<ArrowUpIcon />
								{/if}
							</span>
						{/key}
					</span>
				</InputGroup.Button>
			</span>
		</span>
	{/if}
{/snippet}

<style>
	.send-row {
		--send-row-gap: 0.25rem;
		display: inline-flex;
		gap: var(--send-row-gap);
	}

	.voice-place,
	.send-face {
		display: inline-grid;
	}

	.voice-place {
		transform: translateX(calc(100% + var(--send-row-gap)));
		transition: transform 200ms var(--ease-out-strong);
	}

	.voice-place[data-beside-send='true'] {
		transform: none;
	}

	.send-face {
		transition: opacity 140ms var(--ease-out-strong), transform 140ms var(--ease-out-strong);
	}

	.stop-mark {
		display: block;
		width: 11px;
		height: 11px;
		border-radius: 2.5px;
		corner-shape: round;
		background: currentColor;
	}

	.send-face :global(button:disabled) {
		opacity: 1;
	}

	.send-face[data-shown='false'] {
		visibility: hidden;
		opacity: 0;
		transform: scale(0.8);
		pointer-events: none;
		transition: opacity 140ms var(--ease-out-strong), transform 140ms var(--ease-out-strong), visibility 0s 140ms;
	}

	@media (prefers-reduced-motion: reduce) {
		.voice-place {
			transition: none;
		}

		.send-face[data-shown='false'] {
			transform: none;
		}
	}

	.channel-composer :global(.composer-voice) {
		inset: auto 0 0;
		height: 3rem;
		padding: 0 0.5rem;
	}
	.channel-composer :global(.composer-tools) {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.channel-composer :global(.tiptap) {
		max-height: min(240px, 40dvh);
		overflow-y: auto;
	}
	@media (max-width: 639px) {
		.channel-composer :global(.composer-input) {
			display: grid;
			grid-template-columns: 36px minmax(0, 1fr) auto;
			align-items: end;
			min-height: 0;
			height: auto;
			padding: calc((var(--app-phone-composer-height) - 38px) / 2);
			border-radius: calc(var(--app-phone-composer-height) / 2);
			corner-shape: round;
		}
		.channel-composer :global(.composer-voice) {
			height: calc(var(--app-phone-composer-height) - 2px);
			padding: 0 calc((var(--app-phone-composer-height) - 38px) / 2);
		}
		.channel-composer :global(.composer-attachments),
		.channel-composer :global(.composer-edit-banner) {
			grid-column: 1 / -1;
			grid-row: 1;
		}
		.channel-composer :global(.composer-tools-start),
		.channel-composer :global(.composer-send-end) {
			grid-row: 2;
			margin: 0;
			padding: 0;
		}
		.channel-composer :global(.composer-tools-start) {
			grid-column: 1;
		}
		.channel-composer :global(.composer-send-end) {
			position: relative;
			grid-column: 3;
		}
		.channel-composer :global(.composer-send-end::before) {
			content: '';
			position: absolute;
			inset: -12px;
			z-index: -1;
		}
		.send-row {
			--send-row-gap: 0rem;
		}
		.channel-composer :global(.composer-input button) {
			width: 36px;
			min-width: 36px;
			height: 36px;
			min-height: 36px;
			border-radius: 9999px;
			corner-shape: round;
			transition-property: transform, opacity, background-color, color;
			transition-duration: 150ms;
			transition-timing-function: var(--ease-out-strong);
		}
		.channel-composer :global(.composer-input button:active:not(:disabled)) {
			transform: scale(0.92);
			transition-duration: 100ms;
		}
		.channel-composer :global([data-slot="input-group-control"]) {
			grid-column: 2;
			grid-row: 2;
		}
		.channel-composer :global(.composer-edit-banner) {
			padding-right: 0;
		}
		.channel-composer :global(.composer-input-editing [data-slot="input-group-control"]) {
			grid-column: 1 / 3;
			padding-left: 8px;
		}
		.channel-composer :global(.tiptap) {
			min-height: 36px;
			max-height: calc(4 * 20px + 16px);
			overflow-y: auto;
			padding: 8px 4px 8px 2px;
			font-size: 16px;
			line-height: 20px;
		}
		.channel-composer :global(.tiptap p) {
			margin-block: 0;
		}
		.channel-composer :global([data-slot="input-group-control"] > span) {
			top: 8px;
			left: 2px;
			line-height: 20px;
		}
	}
	@media (max-width: 639px) and (prefers-reduced-motion: reduce) {
		.channel-composer :global(.composer-input button:active:not(:disabled)) {
			transform: none;
		}
	}
</style>
