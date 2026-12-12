import type { MailAttachment, MailAttachmentContent } from './mail-types';

const contentIDReferencePattern = /cid:([^"'\s)>]+)/gi;

export function mailHTMLContentIDs(html: string): Set<string> {
	return new Set([...html.matchAll(contentIDReferencePattern)].map(([, reference]) => decodedContentID(reference)));
}

export function mailHTMLWithInlineImages(html: string, urlByContentID: ReadonlyMap<string, string>): string {
	if (urlByContentID.size === 0) return html;
	return html.replace(contentIDReferencePattern, (citation, reference: string) => urlByContentID.get(decodedContentID(reference)) ?? citation);
}

export function mailInlineImageAttachments(attachments: MailAttachment[], html: string): MailAttachment[] {
	const citedContentIDs = mailHTMLContentIDs(html);
	return attachments.filter((attachment) => attachment.contentID !== '' && citedContentIDs.has(attachment.contentID));
}

export function mailFileAttachments(attachments: MailAttachment[], html: string): MailAttachment[] {
	const inlineImages = new Set(mailInlineImageAttachments(attachments, html));
	return attachments.filter((attachment) => !inlineImages.has(attachment));
}

export function mailAttachmentBlob(content: MailAttachmentContent): Blob {
	const bytes = Uint8Array.from(atob(content.contentBase64), (character) => character.charCodeAt(0));
	return new Blob([bytes], { type: content.contentType });
}

function decodedContentID(reference: string): string {
	try {
		return decodeURIComponent(reference);
	} catch {
		return reference;
	}
}
