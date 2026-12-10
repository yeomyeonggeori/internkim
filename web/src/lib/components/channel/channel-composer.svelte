<script lang="ts" module>
	import type { ChannelOutgoingAttachment } from './channel-api';
	import type { DraftMentions } from '$lib/messenger/mention-draft';

	export type OutgoingMessage = {
		text: string;
		attachments: ChannelOutgoingAttachment[];
		mentions: DraftMentions;
	};
</script>

<script lang="ts">
	import * as Attachment from '$lib/components/ui/attachment/index.js';
	import FileName from '$lib/files/file-name.svelte';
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
	import { ComposerMessageEdit, type MessageEditTarget, type StashedDraft } from './composer-message-edit.svelte';
	import { keepComposerDraft, readComposerDraft } from './composer-draft-storage';
	import type { EditOutcome } from './message-edit';
	import type { ComposerFormat } from './composer-formatting';
	import { canChangeMessages } from './channel-api';
	import { formatAttachmentMeta } from './channel-attachments';
	import { PendingAttachments } from './composer-pending-attachments.svelte';
	import { openOnceKeyboardDismissed } from './keyboard-dismissal';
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
	import FileIcon from '@lucide/svelte/icons/file';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SmilePlusIcon from '@lucide/svelte/icons/smile-plus';
	import XIcon from '@lucide/svelte/icons/x';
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
		onCapture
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
	} = $props();

	const text = createPageText(channelText);
	const isMobile = new IsMobile(640);
	const typesOnTouchKeyboard = new MediaQuery('pointer: coarse');
	let showsSelectionFormatting = $state(false);
	let selectionAnchor = $state<HTMLElement | null>(null);
	let value = $state('');
	let composerEditor = $state<ComposerEditor | null>(null);
	let activeFormats = $state<ComposerFormat[]>([]);
	let isLocalSending = $state(false);
	let submitGeneration = 0;
	const isCurrentlySending = $derived(isSending || isLocalSending);
	let fileInput = $state<HTMLInputElement | null>(null);
	let form = $state<HTMLFormElement | null>(null);
	const pendingAttachments = new PendingAttachments();
	const messageEdit = new ComposerMessageEdit();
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
	export function clear(): void {
		submitGeneration += 1;
		isLocalSending = false;
		pendingAttachments.clear();
		messageEdit.forget();
		value = '';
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
		mentions.forget();
		mentions.remember(draft.mentions);
	}

	function typedDraft(): StashedDraft {
		return { text: value, mentions: mentions.mentionsIn(value) };
	}

	function showKeptDraft(): void {
		shownDraftKey = draftKey;
		const kept = draftKey === undefined ? undefined : readComposerDraft(draftKey);
		if (kept) return showDraft(kept);
		value = '';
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

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (messageEdit.isEditing) return saveEdit();
		const trimmed = value.trim();
		const attachments = pendingAttachments.outgoing;
		if ((!trimmed && attachments.length === 0) || !pendingAttachments.isReady || isCurrentlySending) return;
		const outgoingMentions = mentions.mentionsIn(trimmed);
		const generation = submitGeneration;
		isLocalSending = true;
		value = '';
		keepTypedDraft();
		mentions.forget();
		pendingAttachments.clear();
		showsSelectionFormatting = false;
		selectionAnchor = null;
		activeFormats = [];
		await onSend({ text: trimmed, attachments, mentions: outgoingMentions }).finally(() => {
			if (submitGeneration === generation) isLocalSending = false;
		});
	}

	function filesFromInput(event: Event): File[] {
		if (!(event.currentTarget instanceof HTMLInputElement)) return [];
		const files = Array.from(event.currentTarget.files ?? []);
		event.currentTarget.value = '';
		return files;
	}

	function handleFilesSelected(event: Event): Promise<void> {
		return pendingAttachments.add(filesFromInput(event));
	}

	function handleInput(): void {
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
		selectionAnchor = composerEditor?.selectionElement() ?? null;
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
				<Attachment.Group class="w-full">
					{#each pendingAttachments.items as pending (pending.id)}
						<Attachment.Root size="sm" state={pending.state}>
							{#if pending.isImage}
								<Attachment.Media variant="image">
									<img src={pending.previewURL} alt="" />
								</Attachment.Media>
							{:else}
								<Attachment.Media>
									<FileIcon />
								</Attachment.Media>
							{/if}
							<Attachment.Content>
								<Attachment.Title><FileName name={pending.filename} /></Attachment.Title>
								{#if pending.state === 'processing'}
									<Attachment.Description>{text.attachmentPreparing}</Attachment.Description>
								{:else if pending.state === 'error'}
									<Attachment.Description title={pending.failure}>
										{text.attachmentCannotBeSent}
									</Attachment.Description>
								{:else}
									<Attachment.Description>
										{formatAttachmentMeta({
											mimeType: pending.contentType,
											filename: pending.filename,
											sizeBytes: pending.sizeBytes
										})}
									</Attachment.Description>
								{/if}
							</Attachment.Content>
							<Attachment.Actions>
								<Attachment.Action aria-label={text.removeAttachment} onclick={() => pendingAttachments.remove(pending.id)}>
									<XIcon />
								</Attachment.Action>
							</Attachment.Actions>
						</Attachment.Root>
					{/each}
				</Attachment.Group>
			</InputGroup.Addon>
		{/if}
		<ComposerEditor
			bind:this={composerEditor}
			bind:value
			bind:activeFormats
			placeholder={disabled ? text.composerDisabledPlaceholder : placeholder}
			ariaAttributes={editorAriaAttributes}
			mentionLabels={() => mentions.labels}
			{disabled}
			acceptsDrop={!typesOnTouchKeyboard.current && !messageEdit.isEditing}
			onKeydown={handleKeydown}
			onInput={handleInput}
			onSelectionChange={handleSelectionChange}
			onBlur={() => mentions.close()}
			onPasteFiles={(files) => void attach(files)}
		/>
		{#if !messageEdit.isEditing}
			<InputGroup.Addon align="inline-start" class="composer-tools-start sm:hidden">
				<InputGroup.Button
					variant="ghost"
					size="icon-sm"
					aria-label={text.addAttachment}
					onclick={() => openOnceKeyboardDismissed(() => fileInput?.click())}
					onpointerdown={(event) => event.preventDefault()}
					{disabled}
				>
					<PlusIcon />
				</InputGroup.Button>
			</InputGroup.Addon>
		{/if}
		<InputGroup.Addon align="inline-end" class="composer-send-end sm:hidden" onpointerdown={(event) => event.preventDefault()}>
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
				onpointerdown={(event) => event.preventDefault()}
				disabled={disabled || isCurrentlySending}
			>
				<CheckIcon />
				<span class="sr-only">{text.saveEdit}</span>
			</InputGroup.Button>
		{/if}
	{:else}
		<InputGroup.Button
			type="submit"
			variant="default"
			size="icon-sm"
			class={className}
			onclick={() => feelHaptic('touch')}
			onpointerdown={(event) => event.preventDefault()}
			disabled={disabled ||
				(value.trim().length === 0 && pendingAttachments.items.length === 0) ||
				!pendingAttachments.isReady ||
				isCurrentlySending}
		>
			<ArrowUpIcon />
			<span class="sr-only">{text.send}</span>
		</InputGroup.Button>
	{/if}
{/snippet}

<style>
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
			grid-template-columns: 32px minmax(0, 1fr) 32px;
			align-items: end;
			column-gap: 4px;
			min-height: 0;
			height: auto;
			padding: 3px;
			border-radius: 20px;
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
			grid-column: 3;
		}
		.channel-composer :global(.composer-input button) {
			width: 32px;
			min-width: 32px;
			height: 32px;
			min-height: 32px;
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
			min-height: 32px;
			max-height: calc(4 * 20px + 12px);
			overflow-y: auto;
			padding: 6px 4px;
			font-size: 16px;
			line-height: 20px;
		}
		.channel-composer :global(.tiptap p) {
			margin-block: 0;
		}
		.channel-composer :global([data-slot="input-group-control"] > span) {
			top: 6px;
			left: 4px;
			line-height: 20px;
		}
	}
	@media (max-width: 639px) and (prefers-reduced-motion: reduce) {
		.channel-composer :global(.composer-input button:active:not(:disabled)) {
			transform: none;
		}
	}
</style>
