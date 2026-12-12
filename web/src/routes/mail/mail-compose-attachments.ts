import { largestMailAttachmentsBytes } from '$lib/mail/mail-size-limit';

export type ComposeAttachmentState = 'uploading' | 'done' | 'error';

export type ComposeAttachmentFailure = 'overLimit' | 'uploadFailed';

export type ComposeAttachment = {
	id: string;
	filename: string;
	contentType: string;
	sizeBytes: number;
	isImage: boolean;
	previewAddress: string;
	state: ComposeAttachmentState;
	failure: ComposeAttachmentFailure | null;
	failureReason: string;
	sentBytes: number;
	workspacePath: string;
};

export type AttachableFile = { name: string; type: string; size: number };

export type AttachmentDescriptionLabels = {
	uploading: string;
	overLimit: string;
	uploadFailed: string;
	formatSize: (bytes: number) => string;
};

export const outgoingAttachmentsFolder = 'mail-attachments';

function isCarried(attachment: ComposeAttachment): boolean {
	return attachment.state !== 'error';
}

export function carriedBytes(attachments: ComposeAttachment[]): number {
	return attachments.filter(isCarried).reduce((total, attachment) => total + attachment.sizeBytes, 0);
}

export function isAnyUploading(attachments: ComposeAttachment[]): boolean {
	return attachments.some((attachment) => attachment.state === 'uploading');
}

export function sentWorkspacePaths(attachments: ComposeAttachment[]): string[] {
	return attachments.filter((attachment) => attachment.state === 'done').map((attachment) => attachment.workspacePath);
}

function attachmentOf(file: AttachableFile, id: string, previewAddress: string, fits: boolean): ComposeAttachment {
	return {
		id,
		filename: file.name,
		contentType: file.type,
		sizeBytes: file.size,
		isImage: file.type.startsWith('image/'),
		previewAddress,
		state: fits ? 'uploading' : 'error',
		failure: fits ? null : 'overLimit',
		failureReason: '',
		sentBytes: 0,
		workspacePath: ''
	};
}

export function attachmentsFor<Candidate extends AttachableFile>(
	current: ComposeAttachment[],
	files: Candidate[],
	identify: () => string,
	previewAddressOf: (file: Candidate) => string
): ComposeAttachment[] {
	let bytesLeft = largestMailAttachmentsBytes - carriedBytes(current);
	return files.map((file) => {
		const fits = file.size <= bytesLeft;
		if (fits) bytesLeft -= file.size;
		const isImage = file.type.startsWith('image/');
		return attachmentOf(file, identify(), isImage && fits ? previewAddressOf(file) : '', fits);
	});
}

export function outgoingAttachmentDirectory(homePath: string, uploadID: string): string {
	return `${homePath.replace(/\/+$/, '')}/${outgoingAttachmentsFolder}/${uploadID}`;
}

export function changedAttachment(
	attachments: ComposeAttachment[],
	id: string,
	changes: Partial<ComposeAttachment>
): ComposeAttachment[] {
	return attachments.map((attachment) => (attachment.id === id ? { ...attachment, ...changes } : attachment));
}

export function withoutAttachment(attachments: ComposeAttachment[], id: string): ComposeAttachment[] {
	return attachments.filter((attachment) => attachment.id !== id);
}

export function uploadedFraction(attachment: ComposeAttachment): number {
	if (attachment.sizeBytes <= 0) return 0;
	return Math.min(1, attachment.sentBytes / attachment.sizeBytes);
}

export function attachmentDescription(attachment: ComposeAttachment, labels: AttachmentDescriptionLabels): string {
	if (attachment.failure === 'overLimit') return labels.overLimit;
	if (attachment.failure === 'uploadFailed') return labels.uploadFailed;
	if (attachment.state === 'uploading') return `${labels.uploading} · ${Math.floor(uploadedFraction(attachment) * 100)}%`;
	return labels.formatSize(attachment.sizeBytes);
}

export function isShownInline(attachment: ComposeAttachment): boolean {
	return attachment.isImage && attachment.state !== 'error' && attachment.previewAddress !== '';
}
