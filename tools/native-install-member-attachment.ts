import { withoutEmbeddedMetadata } from '../web/src/lib/images/clean-picture';
import type { ChannelOutgoingAttachment } from '../web/src/lib/components/channel/channel-api';

export type AttachmentFile = { path: string; filename: string; contentType: string };

export async function outgoingAttachmentOf({ path, filename, contentType }: AttachmentFile): Promise<ChannelOutgoingAttachment> {
	return { filename, contentType, content: await withoutEmbeddedMetadata(Bun.file(path, { type: contentType })) };
}
