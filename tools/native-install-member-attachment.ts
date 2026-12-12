import { isReencodedPicture, pictureAttachmentOf } from '../web/src/lib/components/channel/picture-metadata';
import type { ChannelOutgoingAttachment } from '../web/src/lib/components/channel/channel-api';

export type AttachmentFile = { path: string; filename: string; contentType: string };

export async function outgoingAttachmentOf(file: AttachmentFile): Promise<ChannelOutgoingAttachment> {
	const content = Bun.file(file.path);
	if (!isReencodedPicture(file.contentType)) return { filename: file.filename, contentType: file.contentType, content };
	return pictureAttachmentOf(file.filename, file.contentType, new Uint8Array(await content.arrayBuffer()));
}
