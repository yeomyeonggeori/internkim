import type { ChannelMessageAttachment, ChannelOutgoingAttachment } from './channel-api';
import type { AttachmentState } from '$lib/components/ui/attachment/index.js';
import type { AttachmentProgress, AttachmentSourceStatus } from '$lib/stores/attachment-source.svelte';
import type { LightboxItem } from './channel-lightbox.svelte';
import { previewKindOf } from '$lib/files/preview/kind';
import { cleanPictureOf } from '$lib/images/clean-picture';
import type { MessengerAttachment } from '$lib/messenger/messenger-api';

export function attachmentsToOpen(messages: { attachments?: ChannelMessageAttachment[] }[]): MessengerAttachment[] {
	return [...messages]
		.reverse()
		.flatMap((message) => message.attachments ?? [])
		.filter((attachment) => !attachment.isUploading && !attachment.source?.startsWith('blob:'))
		.map((attachment) => ({
			url: attachment.url,
			filename: attachment.filename ?? '',
			contentType: attachment.mimeType ?? '',
			sizeBytes: attachment.sizeBytes ?? 0,
			digest: '',
			widthPixels: attachment.widthPixels,
			heightPixels: attachment.heightPixels
		}));
}

export function openableAttachments(
	attachments: ChannelMessageAttachment[],
	openableAddressOf: (url: string) => string
): ChannelMessageAttachment[] {
	return attachments.map((attachment) => ({
		...attachment,
		source: attachment.source || openableAddressOf(attachment.url)
	}));
}

export function attachmentStateOf(source: string | undefined, status: AttachmentSourceStatus): AttachmentState {
	if (source) return 'done';
	if (status === 'loading') return 'processing';
	if (status === 'failed') return 'error';
	return 'done';
}

export function preparingLabel(label: string, progress: AttachmentProgress | null): string {
	if (!progress || progress.totalBytes <= 0) return label;
	return `${label} ${Math.floor((progress.copiedBytes / progress.totalBytes) * 100)}%`;
}

export type MessagePicture = { address: string; filename: string; identity: string };

export function messagePicturesOf(attachments: ChannelMessageAttachment[]): MessagePicture[] {
	return attachments
		.filter((attachment) => attachment.kind === 'image' && attachment.source)
		.map((attachment) => ({ address: attachment.source ?? '', filename: attachment.filename ?? '', identity: attachment.url }));
}

export function lightboxItemsOf(attachments: ChannelMessageAttachment[]): LightboxItem[] {
	return attachments.flatMap((attachment) => {
		if (!attachment.source) return [];
		const kind = lightboxKindOf(attachment);
		if (!kind) return [];
		return [
			{
				kind,
				source: attachment.source,
				filename: attachment.filename ?? '',
				identity: attachment.url,
				width: attachment.widthPixels,
				height: attachment.heightPixels
			}
		];
	});
}

function lightboxKindOf(attachment: ChannelMessageAttachment): LightboxItem['kind'] | undefined {
	if (attachment.kind === 'image' || attachment.kind === 'video') return attachment.kind;
	return previewKindOf(attachment.filename ?? '') === 'none' ? undefined : 'document';
}

export function formatAttachmentMeta(attachment: {
	mimeType?: string;
	filename?: string;
	sizeBytes?: number;
}): string {
	const parts: string[] = [];
	const typeLabel = attachmentTypeLabel(attachment.mimeType, attachment.filename);
	if (typeLabel) parts.push(typeLabel);
	if (attachment.sizeBytes && attachment.sizeBytes > 0) parts.push(formatBytes(attachment.sizeBytes));
	return parts.join(' · ');
}

function attachmentTypeLabel(mimeType?: string, filename?: string): string {
	const extension = filename?.split('.').pop();
	if (extension && extension !== filename) return extension.toUpperCase();
	return mimeType?.split('/')[1]?.toUpperCase() ?? '';
}

const kilobyte = 1024;
const megabyte = 1024 * 1024;

function formatBytes(bytes: number): string {
	if (bytes < kilobyte) return `${bytes} B`;
	if (bytes < megabyte) return `${Math.round(bytes / kilobyte)} KB`;
	return `${(bytes / megabyte).toFixed(1)} MB`;
}

export function formatReceivedBytes(receivedBytes: number, totalBytes: number): string {
	if (totalBytes <= 0) return formatBytes(receivedBytes);
	if (totalBytes < kilobyte) return `${receivedBytes} / ${totalBytes} B`;
	if (totalBytes < megabyte) return `${Math.round(receivedBytes / kilobyte)} / ${Math.round(totalBytes / kilobyte)} KB`;
	return `${(receivedBytes / megabyte).toFixed(1)} / ${(totalBytes / megabyte).toFixed(1)} MB`;
}

const messagePictureBounds = { maxDimension: 2048, quality: 0.85 };

export async function fileToAttachment(file: File): Promise<ChannelOutgoingAttachment> {
	if (file.type.startsWith('video/')) {
		const { convertVideoForRelay } = await import('./channel-video-conversion');
		return convertVideoForRelay(file);
	}
	const content = await cleanPictureOf(file, messagePictureBounds);
	return { filename: content.name, contentType: content.type || 'application/octet-stream', content };
}
