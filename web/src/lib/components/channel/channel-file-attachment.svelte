<script lang="ts">
	import type { Attachment as ElementAttachment } from 'svelte/attachments';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import type { AttachmentState } from '$lib/components/ui/attachment/index.js';
	import DocumentPreview from '$lib/files/preview/document-preview.svelte';
	import { cardAspectRatioOf, cardPreviewOf, previewKindOf } from '$lib/files/preview/kind';
	import SheetGridTable from '$lib/files/preview/sheet-grid-table.svelte';
	import { thumbnailOf, usualPageAspectRatio, type Thumbnail } from '$lib/files/preview/thumbnail';
	import FileAttachment, { type FileAttachmentCard } from '$lib/components/file-attachment.svelte';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { attachmentSource } from '$lib/stores/attachment-source.svelte';
	import { downloadAttachment } from './attachment-download';
	import type { ChannelMessageAttachment } from './channel-api';
	import { formatAttachmentSize, preparingLabel } from './channel-attachments';

	let {
		attachment,
		attachmentState,
		onOpen
	}: { attachment: ChannelMessageAttachment; attachmentState: AttachmentState; onOpen?: () => void } = $props();

	const text = createPageText(channelText);
	const filename = $derived(attachment.filename ?? attachment.url);
	const cardPreview = $derived(cardPreviewOf(filename, attachment.sizeBytes));
	const hasPreview = $derived(cardPreview !== 'none');
	const wantsThumbnail = $derived(cardPreview === 'thumbnail');
	let thumbnail = $state.raw<Thumbnail | null>(null);
	let hasThumbnailSettled = $state(false);
	let isSeen = $state(false);
	let documentAspectRatio = $state<number | undefined>(undefined);
	const isDocumentShown = $derived(cardPreview === 'document' && isSeen && attachmentState === 'done');
	const isAwaitingDocument = $derived(cardPreview === 'document' && !isSeen && attachmentState !== 'error');
	const isAwaitingThumbnail = $derived(wantsThumbnail && !hasThumbnailSettled && attachmentState !== 'error');
	const isIconShown = $derived(!thumbnail && !isDocumentShown && !isAwaitingThumbnail && !isAwaitingDocument && attachmentState !== 'error');
	const pageAspectRatio = $derived(pageAspectRatioOf(thumbnail));
	const description = $derived(describedState(attachmentState));
	const card = $derived<FileAttachmentCard | undefined>(
		hasPreview && attachmentState !== 'error'
			? {
					variant: thumbnail || isDocumentShown ? 'image' : 'icon',
					style: pageAspectRatio ? `aspect-ratio: ${pageAspectRatio}` : undefined,
					attach: attachment.source ? previewsWhenSeen() : undefined
				}
			: undefined
	);

	function describedState(state: AttachmentState): string {
		if (state === 'uploading') return text.attachmentUploading;
		if (state === 'error') return text.attachmentUnavailable;
		if (state === 'processing') return preparingLabel(text.attachmentPreparing, attachmentSource.progress(attachment.url));
		return [formatAttachmentSize(attachment.sizeBytes), countOf(thumbnail)].filter(Boolean).join(' · ');
	}

	function pageAspectRatioOf(shown: Thumbnail | null): number | undefined {
		if (shown?.kind === 'page') return shown.aspectRatio;
		if (wantsThumbnail && previewKindOf(filename) === 'pdf') return usualPageAspectRatio;
		return documentAspectRatio;
	}

	function countOf(shown: Thumbnail | null): string {
		if (shown?.kind === 'page' && shown.pageCount > 1) return text.pageCount.replace('{count}', String(shown.pageCount));
		if (shown?.kind === 'sheet' && shown.sheetCount > 1) return text.sheetCount.replace('{count}', String(shown.sheetCount));
		return '';
	}

	function readAddress(): Promise<string> {
		return attachmentSource.readable(attachment.url, attachment.source ?? '');
	}

	function downloadThisFile(): void {
		downloadAttachment(attachment.source ?? '', filename, attachment.url);
	}

	function drawThumbnail() {
		thumbnailOf(attachment.url, readAddress, filename)
			.then(
				(drawn) => (thumbnail = drawn),
				(error: unknown) => console.warn('attachment thumbnail failed', error)
			)
			.finally(() => (hasThumbnailSettled = true));
	}

	function previewsWhenSeen(): ElementAttachment<HTMLElement> {
		return (element) => {
			const observer = new IntersectionObserver(
				([entry]) => {
					if (!entry?.isIntersecting) return;
					observer.disconnect();
					isSeen = true;
					if (wantsThumbnail) drawThumbnail();
				},
				{ rootMargin: '400px 0px' }
			);
			observer.observe(element);
			return () => observer.disconnect();
		};
	}
</script>

{#snippet cardMedia()}
	{#if thumbnail?.kind === 'page'}
		<img src={thumbnail.address} alt="" loading="lazy" decoding="async" class="h-full w-full bg-white object-cover object-top" />
	{:else if thumbnail?.kind === 'sheet'}
		<div aria-hidden="true" class="bg-background pointer-events-none absolute inset-0 overflow-hidden">
			<div style="zoom: 0.55"><SheetGridTable grid={thumbnail.grid} /></div>
		</div>
	{:else if isDocumentShown && attachment.source}
		<div aria-hidden="true" inert class="bg-background pointer-events-none absolute inset-0 overflow-hidden text-left">
			<div class="h-[200%] w-[200%] origin-top-left scale-50">
				<DocumentPreview
					fileName={filename}
					size={attachment.sizeBytes}
					readURL={readAddress}
					isMiniature
					onAspectRatio={(aspectRatio) => (documentAspectRatio = cardAspectRatioOf(aspectRatio))}
				/>
			</div>
		</div>
	{:else}
		<Skeleton class="absolute inset-0 rounded-none" />
	{/if}
{/snippet}

<FileAttachment
	name={filename}
	state={attachmentState}
	{description}
	failure={attachmentState === 'error' ? attachmentSource.failure(attachment.url) : undefined}
	sizeBytes={attachment.sizeBytes}
	{card}
	preview={isIconShown || attachmentState === 'error' ? undefined : cardMedia}
	downloadIdentity={attachment.url}
	{onOpen}
	onDownload={attachment.source ? downloadThisFile : undefined}
	onRetry={() => attachmentSource.retry(attachment.url)}
/>
