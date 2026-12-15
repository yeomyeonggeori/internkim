import { largestMailAttachmentsBytes } from '$lib/mail/mail-size-limit';

export type ComposeAttachmentState = 'uploading' | 'done' | 'error';

export type ComposeAttachmentFailure = 'overLimit' | 'uploadFailed' | 'attachAgain';

export type ComposeAttachment = {
	id: string;
	file: File;
	isImage: boolean;
	previewAddress: string;
	state: ComposeAttachmentState;
	failure: ComposeAttachmentFailure | null;
	failureReason: string;
	sentBytes: number;
	stagedObject: string;
};

export type AttachmentDescriptionLabels = {
	uploading: string;
	overLimit: string;
	uploadFailed: string;
	attachAgain: string;
	formatSize: (bytes: number) => string;
};

function isCarried(attachment: ComposeAttachment): boolean {
	return attachment.state !== 'error';
}

export function carriedBytes(attachments: ComposeAttachment[]): number {
	return attachments.filter(isCarried).reduce((total, attachment) => total + attachment.file.size, 0);
}

export function isAnyUploading(attachments: ComposeAttachment[]): boolean {
	return attachments.some((attachment) => attachment.state === 'uploading');
}

export function namedInRefusal(attachments: ComposeAttachment[], refusal: string): ComposeAttachment[] {
	return attachments.filter((attachment) => attachment.stagedObject !== '' && refusal.includes(attachment.stagedObject));
}

export function markedToAttachAgain(attachments: ComposeAttachment[], refused: ComposeAttachment[], refusal: string): ComposeAttachment[] {
	const refusedIDs = new Set(refused.map((attachment) => attachment.id));
	return attachments.map((attachment) =>
		refusedIDs.has(attachment.id) ? { ...attachment, state: 'error', failure: 'attachAgain', failureReason: refusal } : attachment
	);
}

export function isAnyToAttachAgain(attachments: ComposeAttachment[]): boolean {
	return attachments.some((attachment) => attachment.failure === 'attachAgain');
}

export function storedPathsOf(attachments: ComposeAttachment[]): string[] {
	return attachments.filter((attachment) => attachment.state === 'done').map((attachment) => attachment.stagedObject);
}

function attachmentOf(file: File, id: string, previewAddress: string, fits: boolean): ComposeAttachment {
	return {
		id,
		file,
		isImage: file.type.startsWith('image/'),
		previewAddress,
		state: fits ? 'uploading' : 'error',
		failure: fits ? null : 'overLimit',
		failureReason: '',
		sentBytes: 0,
		stagedObject: ''
	};
}

export function attachmentsFor(
	current: ComposeAttachment[],
	files: File[],
	identify: () => string,
	previewAddressOf: (file: File) => string
): ComposeAttachment[] {
	let bytesLeft = largestMailAttachmentsBytes - carriedBytes(current);
	return files.map((file) => {
		const fits = file.size <= bytesLeft;
		if (fits) bytesLeft -= file.size;
		const isImage = file.type.startsWith('image/');
		return attachmentOf(file, identify(), isImage && fits ? previewAddressOf(file) : '', fits);
	});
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
	if (attachment.file.size <= 0) return 0;
	return Math.min(1, attachment.sentBytes / attachment.file.size);
}

export function attachmentDescription(attachment: ComposeAttachment, labels: AttachmentDescriptionLabels): string {
	if (attachment.failure === 'overLimit') return labels.overLimit;
	if (attachment.failure === 'uploadFailed') return labels.uploadFailed;
	if (attachment.failure === 'attachAgain') return labels.attachAgain;
	if (attachment.state === 'uploading') return `${labels.uploading} · ${Math.floor(uploadedFraction(attachment) * 100)}%`;
	return labels.formatSize(attachment.file.size);
}

export function isShownInline(attachment: ComposeAttachment): boolean {
	return attachment.isImage && attachment.state !== 'error' && attachment.previewAddress !== '';
}
