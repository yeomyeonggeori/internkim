<script lang="ts">
	import ImageIcon from '@lucide/svelte/icons/image';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import SendIcon from '@lucide/svelte/icons/send';
	import XIcon from '@lucide/svelte/icons/x';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { filesToAttachFromClipboard } from '$lib/components/channel/clipboard-files';
	import { ConversationFileDrag, receivesFileDrag } from '$lib/components/channel/conversation-file-drag.svelte';
	import ConversationFileDropOverlay from '$lib/components/channel/conversation-file-drop-overlay.svelte';
	import FileAttachment from '$lib/components/file-attachment.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Separator } from '$lib/components/ui/separator';
	import * as Sheet from '$lib/components/ui/sheet';
	import { Textarea } from '$lib/components/ui/textarea';
	import { formatFileSize } from '$lib/files/view';
	import { fileAttachmentText } from '$lib/i18n/file-attachment-text';
	import { createPageText, type PageText } from '$lib/i18n/page-text.svelte';
	import { largestMailAttachmentsBytes } from '$lib/mail/mail-size-limit';
	import {
		attachmentDescription,
		attachmentsFor,
		carriedBytes,
		changedAttachment,
		isAnyToAttachAgain,
		isAnyUploading,
		isShownInline,
		withoutAttachment,
		type ComposeAttachment
	} from './mail-compose-attachments';
	import { stageWorkspaceFile } from '../files/files-api';
	import type { ComposeDraft } from './mail-types';
	import type { MailComposeFocusField } from './mail-page-controller-types';
	import type { mailText } from './text';

	type Props = {
		open: boolean;
		composeDraft: ComposeDraft;
		composeMessage: string;
		isSending: boolean;
		fromAddress: string;
		focusField: MailComposeFocusField;
		text: PageText<typeof mailText>;
		sendMessage: () => void | Promise<void>;
	};

	let {
		open = $bindable(false),
		composeDraft = $bindable(),
		composeMessage,
		isSending,
		fromAddress,
		focusField,
		text,
		sendMessage
	}: Props = $props();

	const formID = 'mail-compose-form';
	const fieldRowClass = 'flex min-h-10 items-center gap-2.5 border-b pr-4 pl-2';
	const labelClass = 'w-[4.5rem] shrink-0 justify-end text-[13px] font-normal text-muted-foreground sm:w-22';
	const fieldClass = 'h-10 rounded-none border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent';

	const attachmentText = createPageText(fileAttachmentText);
	const isMobile = new MediaQuery('(max-width: 639px)');
	const limitLabel = formatFileSize(largestMailAttachmentsBytes);
	const fileDrag = new ConversationFileDrag({ onFiles: attachFiles, isDisabled: () => isSending });

	let isCopyShown = $state(false);
	let recipientInput = $state<HTMLInputElement | null>(null);
	let subjectInput = $state<HTMLInputElement | null>(null);
	let bodyTextarea = $state<HTMLTextAreaElement | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);
	let photoInput = $state<HTMLInputElement | null>(null);

	const attachments = $derived(composeDraft.attachments);
	const inlineImages = $derived(attachments.filter(isShownInline));
	const attachedFiles = $derived(attachments.filter((attachment) => !isShownInline(attachment)));
	const sizeOfMail = $derived(formatFileSize(carriedBytes(attachments)));
	const hasBody = $derived(composeDraft.body.trim() !== '' || attachments.some((attachment) => attachment.state === 'done'));
	const canSend = $derived(!isSending && composeDraft.to.trim() !== '' && hasBody && !isAnyUploading(attachments) && !isAnyToAttachAgain(attachments));
	const descriptionLabels = $derived({
		uploading: text.composeSheet.uploading,
		overLimit: text.composeSheet.overLimit.replace('{limit}', limitLabel),
		uploadFailed: text.composeSheet.uploadFailed,
		attachAgain: text.composeSheet.attachAgain,
		formatSize: formatFileSize
	});

	$effect(() => {
		if (open) return;
		untrack(() => forgetPreviews(composeDraft.attachments));
	});

	function forgetPreviews(forgotten: ComposeAttachment[]) {
		for (const attachment of forgotten) if (attachment.previewAddress) URL.revokeObjectURL(attachment.previewAddress);
	}

	function focusRequestedField(event: Event) {
		event.preventDefault();
		const field = { to: recipientInput, subject: subjectInput, body: bodyTextarea }[focusField];
		field?.focus();
	}

	function submitCompose(event: SubmitEvent) {
		event.preventDefault();
		if (canSend) sendMessage();
	}

	function changeAttachment(id: string, changes: Partial<ComposeAttachment>) {
		composeDraft.attachments = changedAttachment(composeDraft.attachments, id, changes);
	}

	function attachFiles(files: File[]) {
		if (files.length === 0) return;
		const added = attachmentsFor(composeDraft.attachments, files, () => crypto.randomUUID(), (file) => URL.createObjectURL(file));
		composeDraft.attachments = [...composeDraft.attachments, ...added];
		for (const attachment of added) if (attachment.state === 'uploading') void stage(attachment);
	}

	async function stage({ id, file }: ComposeAttachment) {
		try {
			const stagedObject = await stageWorkspaceFile(file, (sentBytes) => changeAttachment(id, { sentBytes }));
			changeAttachment(id, { state: 'done', stagedObject });
		} catch (failure) {
			const failureReason = failure instanceof Error ? failure.message : '';
			changeAttachment(id, { state: 'error', failure: 'uploadFailed', failureReason });
		}
	}

	function removeAttachment(attachment: ComposeAttachment) {
		forgetPreviews([attachment]);
		composeDraft.attachments = withoutAttachment(composeDraft.attachments, attachment.id);
	}

	function attachChosenFiles(event: Event & { currentTarget: HTMLInputElement }) {
		attachFiles(Array.from(event.currentTarget.files ?? []));
		event.currentTarget.value = '';
	}

	function attachPastedFiles(event: ClipboardEvent) {
		const files = filesToAttachFromClipboard(event.clipboardData);
		if (files.length === 0) return;
		event.preventDefault();
		attachFiles(files);
	}
</script>

{#snippet fromRow()}
	{#if isMobile.current && !isCopyShown}
		<button type="button" class="{fieldRowClass} w-full text-left" onclick={() => (isCopyShown = true)}>
			<span class="{labelClass} flex text-right">{text.fields.cc}, {text.composeSheet.from}:</span>
			<span class="min-w-0 flex-1 truncate text-sm">{fromAddress}</span>
		</button>
	{:else}
		<div class={fieldRowClass}>
			<span class="{labelClass} flex text-right">{text.composeSheet.from}:</span>
			<span class="min-w-0 flex-1 truncate text-sm">{fromAddress}</span>
		</div>
	{/if}
{/snippet}

{#snippet copyRows()}
	<div class={fieldRowClass}>
		<Label for="mail-compose-cc" class={labelClass}>{text.fields.cc}:</Label>
		<Input id="mail-compose-cc" class={fieldClass} bind:value={composeDraft.cc} />
	</div>
	<div class={fieldRowClass}>
		<Label for="mail-compose-bcc" class={labelClass}>{text.fields.bcc}:</Label>
		<Input id="mail-compose-bcc" class={fieldClass} bind:value={composeDraft.bcc} />
	</div>
{/snippet}

{#snippet inlineImage(attachment: ComposeAttachment)}
	<figure class="relative m-0 w-60 max-sm:w-50">
		<img src={attachment.previewAddress} alt="" class="max-h-60 w-full rounded-lg border object-cover" />
		<Button
			type="button"
			variant="secondary"
			size="icon-xs"
			class="absolute top-1.5 right-1.5"
			aria-label={attachmentText.remove.replace('{name}', attachment.file.name)}
			onclick={() => removeAttachment(attachment)}
		>
			<XIcon />
		</Button>
		<figcaption class="mt-1.5 truncate text-xs text-muted-foreground tabular-nums">
			{attachment.file.name} · {attachmentDescription(attachment, descriptionLabels)}
		</figcaption>
	</figure>
{/snippet}

<Sheet.Root bind:open>
	<Sheet.Content class="flex w-full flex-col gap-0 p-0 sm:max-w-2xl" showCloseButton={false} onOpenAutoFocus={focusRequestedField}>
		<div class="flex min-h-0 flex-1 flex-col" use:receivesFileDrag={fileDrag}>
			{#if isMobile.current}
				<header class="grid h-13 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b px-3">
					<Sheet.Close class="justify-self-start">
						{#snippet child({ props })}
							<Button variant="ghost" size="lg" class="text-muted-foreground" {...props}>{text.composeSheet.cancel}</Button>
						{/snippet}
					</Sheet.Close>
					<Sheet.Title class="text-base">{text.composeSheet.title}</Sheet.Title>
					<Button type="submit" form={formID} size="icon-lg" class="justify-self-end" aria-label={text.composeSheet.send} disabled={!canSend}>
						<SendIcon />
					</Button>
				</header>
			{:else}
				<header class="flex h-14 shrink-0 items-center gap-2 border-b pr-3 pl-4">
					<Sheet.Title class="flex-1 text-base">{text.composeSheet.title}</Sheet.Title>
					<Button type="submit" form={formID} disabled={!canSend}>
						<SendIcon />
						{isSending ? text.composeSheet.sending : text.composeSheet.send}
					</Button>
					<Separator orientation="vertical" class="mx-0.5 !h-5" />
					<Sheet.Close>
						{#snippet child({ props })}
							<Button variant="ghost" size="icon" aria-label={text.composeSheet.close} {...props}><XIcon /></Button>
						{/snippet}
					</Sheet.Close>
				</header>
			{/if}
			<Sheet.Description class="sr-only">{fromAddress}</Sheet.Description>
			{#if composeMessage}
				<p role="alert" class="shrink-0 border-b px-4 py-2 text-xs leading-5 text-destructive">{composeMessage}</p>
			{/if}

			<form id={formID} class="flex min-h-0 flex-1 flex-col" onsubmit={submitCompose}>
				<div class={fieldRowClass}>
					<Label for="mail-compose-to" class={labelClass}>{text.to}:</Label>
					<Input id="mail-compose-to" class={fieldClass} bind:ref={recipientInput} bind:value={composeDraft.to} placeholder="name@example.com" />
					{#if !isCopyShown && !isMobile.current}
						<Button type="button" variant="ghost" size="sm" class="shrink-0 text-xs text-muted-foreground" onclick={() => (isCopyShown = true)}>
							{text.fields.cc} · {text.fields.bcc}
						</Button>
					{/if}
				</div>

				{#if isMobile.current}
					{#if isCopyShown}{@render copyRows()}{/if}
					{@render fromRow()}
				{:else if isCopyShown}
					{@render copyRows()}
				{/if}

				<div class={fieldRowClass}>
					<Label for="mail-compose-subject" class={labelClass}>{text.fields.subject}:</Label>
					<Input id="mail-compose-subject" class="{fieldClass} font-medium" bind:ref={subjectInput} bind:value={composeDraft.subject} />
				</div>

				{#if !isMobile.current}{@render fromRow()}{/if}

				<div class="relative flex min-h-0 flex-1 flex-col">
					<div class="min-h-0 flex-1 overflow-y-auto">
						<Label for="mail-compose-body" class="sr-only">{text.fields.body}</Label>
						<Textarea
							id="mail-compose-body"
							class="min-h-48 resize-none rounded-none border-0 bg-transparent px-5 py-4 text-sm leading-6 shadow-none focus-visible:ring-0 dark:bg-transparent"
							bind:ref={bodyTextarea}
							bind:value={composeDraft.body}
							onpaste={attachPastedFiles}
						/>
						{#if attachments.length > 0}
							<div class="flex flex-col gap-3 px-5 pb-5">
								{#each inlineImages as attachment (attachment.id)}
									{@render inlineImage(attachment)}
								{/each}
								{#if attachedFiles.length > 0}
									<ul class="flex flex-wrap gap-2 max-sm:flex-col" aria-label={text.composeSheet.attachedFiles}>
										{#each attachedFiles as attachment (attachment.id)}
											<li class="max-w-64 min-w-0 max-sm:max-w-full">
												<FileAttachment
													name={attachment.file.name}
													size="sm"
													state={attachment.state}
													description={attachmentDescription(attachment, descriptionLabels)}
													failure={attachment.failureReason || undefined}
													onRemove={() => removeAttachment(attachment)}
												/>
											</li>
										{/each}
									</ul>
								{/if}
							</div>
						{/if}
					</div>
					<ConversationFileDropOverlay
						visible={fileDrag.isOver}
						title={text.composeSheet.dropTitle}
						description={text.composeSheet.dropDescription.replace('{limit}', limitLabel)}
					/>
				</div>

				<div class="flex shrink-0 items-center gap-1 border-t px-4 py-2.5 max-sm:px-2 max-sm:pt-1.5 max-sm:pb-[max(0.5rem,var(--app-safe-bottom))]">
					<input bind:this={fileInput} type="file" multiple class="hidden" onchange={attachChosenFiles} />
					{#if isMobile.current}
						<input bind:this={photoInput} type="file" accept="image/*" capture="environment" multiple class="hidden" onchange={attachChosenFiles} />
						<Button type="button" variant="ghost" size="icon-lg" aria-label={text.composeSheet.attach} onclick={() => fileInput?.click()}>
							<PaperclipIcon />
						</Button>
						<Button type="button" variant="ghost" size="icon-lg" aria-label={text.composeSheet.attachPhoto} onclick={() => photoInput?.click()}>
							<ImageIcon />
						</Button>
					{:else}
						<Button type="button" variant="outline" size="lg" onclick={() => fileInput?.click()}>
							<PaperclipIcon />
							{text.composeSheet.attach}
						</Button>
					{/if}
					{#if attachments.length > 0}
						<span class="ml-auto pr-2 text-xs text-muted-foreground tabular-nums">
							{(isMobile.current ? text.composeSheet.mailSizeShort : text.composeSheet.mailSize)
								.replace('{size}', sizeOfMail)
								.replace('{limit}', limitLabel)}
						</span>
					{/if}
				</div>
			</form>
		</div>
	</Sheet.Content>
</Sheet.Root>
