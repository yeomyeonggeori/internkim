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

export async function downloadMailAttachment(message: MailMessage, attachment: MailAttachment, errors: MailErrorMessages): Promise<void> {
	const content = await fetchMailAttachment(message, attachment.partID, errors);
	const url = URL.createObjectURL(mailAttachmentBlob(content));
	const link = document.createElement('a');
	link.href = url;
	link.download = attachment.filename || content.filename || `attachment-${attachment.partID}`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url));
}
