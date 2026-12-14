import { downloadFile } from '$lib/files/download';
import { isSupabaseConfigured } from '$lib/supabase';
import { openedThroughTheHost, type TransferProgress } from '$lib/transfer/company-transfer';
import { unopenedImageAddress } from './mail-message-attachments';
import type { MailAttachment, MailMessage } from './mail-types';

const imagesOpenedAtOnce = 10;

export async function openInlineImages(
	message: MailMessage,
	inlineImages: MailAttachment[],
	onOpened: (contentID: string, address: string) => void
): Promise<void> {
	const unopened = [...inlineImages];
	const openInTurn = async () => {
		for (let image = unopened.shift(); image; image = unopened.shift()) {
			onOpened(image.contentID, await attachmentFileAddress(message, image).catch(() => unopenedImageAddress));
		}
	};
	await Promise.all(Array.from({ length: imagesOpenedAtOnce }, openInTurn));
}

export function mailAttachmentIdentity(message: MailMessage, attachment: MailAttachment): string {
	return `mail:${message.mailbox}/${message.uid}/${attachment.partID}`;
}

function attachmentFilename(attachment: MailAttachment): string {
	return attachment.filename || `attachment-${attachment.partID}`;
}

function attachmentFileAddressOnTheDevice(message: MailMessage, attachment: MailAttachment): string {
	const messagePath = `${encodeURIComponent(message.mailbox)}/${message.uid}`;
	const query = new URLSearchParams({ part: attachment.partID });
	return new URL(`/mail/api/messages/${messagePath}/attachment/file?${query}`, window.location.origin).toString();
}

async function attachmentFileAddress(message: MailMessage, attachment: MailAttachment, onProgress?: TransferProgress): Promise<string> {
	if (!isSupabaseConfigured()) return attachmentFileAddressOnTheDevice(message, attachment);
	const target = { mailbox: message.mailbox, messageUID: String(message.uid), partID: attachment.partID, sizeBytes: attachment.size };
	return openedThroughTheHost('person.mail.attachment.download', target, onProgress);
}

export async function downloadMailAttachment(message: MailMessage, attachment: MailAttachment, onProgress?: TransferProgress): Promise<void> {
	const filename = attachmentFilename(attachment);
	await downloadFile(await attachmentFileAddress(message, attachment, onProgress), filename);
}
