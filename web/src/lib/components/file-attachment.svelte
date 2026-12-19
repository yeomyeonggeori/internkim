<script lang="ts" module>
	import type { AttachmentMediaVariant } from '$lib/components/ui/attachment/attachment-media.svelte';
	import type { Attachment as ElementAttachment } from 'svelte/attachments';

	export type FileAttachmentCard = {
		variant: AttachmentMediaVariant;
		style?: string;
		attach?: ElementAttachment<HTMLElement>;
	};
</script>

<script lang="ts">
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import XIcon from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import * as Attachment from '$lib/components/ui/attachment/index.js';
	import type { AttachmentState } from '$lib/components/ui/attachment/index.js';
	import { downloadText } from '$lib/i18n/download-text';
	import { fileAttachmentText } from '$lib/i18n/file-attachment-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import DownloadIndicator from '$lib/files/download-indicator.svelte';
	import { downloadProgress } from '$lib/files/download-progress.svelte';
	import { receivingDescription } from '$lib/files/file-attachment-description';
	import FileName from '$lib/files/file-name.svelte';
	import FileTypeIcon from '$lib/files/file-type-icon.svelte';

	type Props = {
		name: string;
		state?: AttachmentState;
		size?: 'sm' | 'default';
		description?: string;
		failure?: string;
		sizeBytes?: number;
		imageAddress?: string;
		card?: FileAttachmentCard;
		preview?: Snippet;
		downloadIdentity?: string;
		onOpen?: () => void;
		onDownload?: () => void;
		onRemove?: () => void;
		onRetry?: () => void;
	};

	let {
		name,
		state = 'done',
		size = 'default',
		description = '',
		failure,
		sizeBytes = 0,
		imageAddress,
		card,
		preview,
		downloadIdentity,
		onOpen,
		onDownload,
		onRemove,
		onRetry
	}: Props = $props();

	const text = createPageText(fileAttachmentText);
	const downloadingText = createPageText(downloadText);
	const isFailed = $derived(state === 'error');
	const download = $derived(downloadIdentity ? downloadProgress.stateOf(downloadIdentity) : null);
	const isOpenable = $derived(Boolean(onOpen) && state === 'done');
	const isNameDownloadable = $derived(!onOpen && Boolean(onDownload) && state === 'done');
	const isDownloadable = $derived(Boolean(onDownload) && state !== 'uploading' && !isFailed);
	const mediaVariant = $derived(card?.variant ?? (imageAddress ? 'image' : 'icon'));
	const isTileShown = $derived(!preview && !imageAddress);
	const shownDescription = $derived(
		download?.phase === 'running'
			? receivingDescription(downloadingText.receiving, download.progress, sizeBytes)
			: description
	);
</script>

<Attachment.Root orientation={card ? 'vertical' : 'horizontal'} size={card ? 'lg' : size} {state}>
	{#if isOpenable}
		<Attachment.Trigger aria-label={text.open.replace('{name}', name)} onclick={onOpen} />
	{/if}
	<Attachment.Media
		variant={mediaVariant}
		class={isTileShown && !card ? 'bg-transparent' : undefined}
		style={card?.style}
		{@attach card?.attach}
	>
		{#if preview}
			{@render preview()}
		{:else if imageAddress}
			<img src={imageAddress} alt="" />
		{:else}
			<FileTypeIcon {name} class={card ? 'size-16' : 'size-full'} />
		{/if}
	</Attachment.Media>
	<Attachment.Content>
		<Attachment.Title>
			{#if isNameDownloadable}
				<button type="button" class="block max-w-full text-left hover:underline" onclick={onDownload}>
					<FileName {name} />
				</button>
			{:else}
				<FileName {name} />
			{/if}
		</Attachment.Title>
		{#if shownDescription}
			<Attachment.Description title={isFailed ? failure : undefined}>
				{#if isFailed}<CircleAlertIcon class="mr-1 inline size-3.5 -translate-y-px align-middle" />{/if}<span class="tabular-nums">{shownDescription}</span>
			</Attachment.Description>
		{/if}
	</Attachment.Content>
	{#if onRemove}
		<Attachment.Actions>
			<Attachment.Action aria-label={text.remove.replace('{name}', name)} onclick={onRemove}>
				<XIcon />
			</Attachment.Action>
		</Attachment.Actions>
	{:else if isFailed && onRetry}
		<Attachment.Actions>
			<Attachment.Action aria-label={text.retry} onclick={onRetry}>
				<RotateCwIcon />
			</Attachment.Action>
		</Attachment.Actions>
	{:else if isDownloadable}
		<Attachment.Actions>
			<Attachment.Action
				variant={card ? 'secondary' : 'ghost'}
				aria-label={text.download.replace('{name}', name)}
				onclick={onDownload}
			>
				<DownloadIndicator identity={downloadIdentity ?? ''} class="size-6">
					{#snippet idle()}
						<DownloadIcon />
					{/snippet}
				</DownloadIndicator>
			</Attachment.Action>
		</Attachment.Actions>
	{/if}
</Attachment.Root>
