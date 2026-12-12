import { downloadFile } from '$lib/files/download';
import { isSupabaseConfigured } from '$lib/supabase';
import { copiedForReading, signedForReading, type TransferProgress } from '$lib/transfer/company-transfer';
import { fetchMailAttachment, type MailErrorMessages } from './mail-api';
import { mailAttachmentBlob } from './mail-message-attachments';
import type { MailAttachment, MailMessage } from './mail-types';

export async function loadInlineImageURLs(
	message: MailMessage,
	inlineImages: MailAttachment[],
	errors: MailErrorMessages
): Promise<ReadonlyMap<string, string>> {
	const loaded = await Promise.allSettled(
		inlineImages.map(async (attachment) => {
			const content = await fetchMailAttachment(message, attachment.partID, errors);
			return [attachment.contentID, URL.createObjectURL(mailAttachmentBlob(content))] as const;
		})
	);
	return new Map(loaded.flatMap((outcome) => (outcome.status === 'fulfilled' ? [outcome.value] : [])));
}

export function revokeObjectURLs(urlByContentID: ReadonlyMap<string, string>): void {
	for (const url of urlByContentID.values()) URL.revokeObjectURL(url);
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

async function attachmentFileAddress(
	message: MailMessage,
	attachment: MailAttachment,
	filename: string,
	onProgress?: TransferProgress
): Promise<string> {
	if (!isSupabaseConfigured()) return attachmentFileAddressOnTheDevice(message, attachment);
	const target = { mailbox: message.mailbox, messageUID: String(message.uid), partID: attachment.partID };
	const copy = await copiedForReading('person.mail.attachment.download', target, onProgress);
	return signedForReading(copy.address, filename);
}

export async function downloadMailAttachment(message: MailMessage, attachment: MailAttachment, onProgress?: TransferProgress): Promise<void> {
	const filename = attachmentFilename(attachment);
	await downloadFile(await attachmentFileAddress(message, attachment, filename, onProgress), filename);
}
