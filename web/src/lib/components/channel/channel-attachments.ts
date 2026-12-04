import type { ChannelMessageAttachment, ChannelOutgoingAttachment } from './channel-api';
import type { AttachmentState } from '$lib/components/ui/attachment/index.js';
import type { AttachmentProgress, AttachmentSourceStatus } from '$lib/stores/attachment-source.svelte';
import type { LightboxItem } from './channel-lightbox.svelte';
import { previewKindOf } from '$lib/files/preview/kind';
import { encodeCanvasAsWebP } from '$lib/images/encode-webp';
import { withoutPictureMetadata } from './picture-metadata';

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

const defaultMaxImageDimension = 2048;
const defaultImageQuality = 0.85;
const reencodedImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

export type AttachmentEncodeOptions = {
	maxDimension?: number;
	quality?: number;
};

export async function fileToAttachment(
	file: File,
	options: AttachmentEncodeOptions = {}
): Promise<ChannelOutgoingAttachment> {
	if (reencodedImageTypes.has(file.type)) return reencodeImage(file, options);
	if (file.type.startsWith('video/')) {
		const { convertVideoForRelay } = await import('./channel-video-conversion');
		return convertVideoForRelay(file);
	}
	return {
		filename: file.name,
		contentType: file.type || 'application/octet-stream',
		content: file
	};
}

async function reencodeImage(file: File, options: AttachmentEncodeOptions): Promise<ChannelOutgoingAttachment> {
	const maxDimension = options.maxDimension ?? defaultMaxImageDimension;
	const quality = options.quality ?? defaultImageQuality;
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
	const width = Math.max(1, Math.round(bitmap.width * scale));
	const height = Math.max(1, Math.round(bitmap.height * scale));
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	if (!context) throw new Error('canvas 2d context unavailable');
	context.drawImage(bitmap, 0, 0, width, height);
	bitmap.close();
	const fallbackType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
	const { blob, contentType } = await encodeCanvasAsWebP(canvas, { quality, fallbackType });
	const encoded = new Uint8Array(await blob.arrayBuffer());
	return {
		filename: withExtension(file.name, contentType),
		contentType,
		content: new Blob([withoutPictureMetadata(encoded, contentType)], { type: contentType })
	};
}

function withExtension(filename: string, contentType: string): string {
	const extension = contentType === 'image/webp' ? 'webp' : contentType === 'image/png' ? 'png' : 'jpg';
	const base = filename.replace(/\.[^.]+$/, '');
	return `${base || 'image'}.${extension}`;
}
