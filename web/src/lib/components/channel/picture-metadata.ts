import { withoutPictureMetadata } from '../../../../../.dependency/blueclaw/chatd/src/adapters/buzz/picture-metadata.ts';
import type { ChannelOutgoingAttachment } from './channel-api';

const reencodedPictureTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function isReencodedPicture(contentType: string): boolean {
	return reencodedPictureTypes.has(contentType);
}

export function pictureAttachmentOf(
	filename: string,
	contentType: string,
	encoded: Uint8Array<ArrayBuffer>
): ChannelOutgoingAttachment {
	return {
		filename: withExtension(filename, contentType),
		contentType,
		content: new Blob([withoutPictureMetadata(encoded).bytes], { type: contentType })
	};
}

function withExtension(filename: string, contentType: string): string {
	const extension = contentType === 'image/webp' ? 'webp' : contentType === 'image/png' ? 'png' : 'jpg';
	const base = filename.replace(/\.[^.]+$/, '');
	return `${base || 'image'}.${extension}`;
}
