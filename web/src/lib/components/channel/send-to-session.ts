import { keepChannelAttachment, sendOutgoingMessage, stageChannelAttachments } from './channel-api';
import type { OutgoingMessage } from './channel-composer.svelte';

export type FollowedSession = { channelID: string; rootID: string; sentAt: string };

export async function sendToSession(
	channelID: string,
	draft: OutgoingMessage,
	rootID: string | undefined
): Promise<FollowedSession | undefined> {
	const sentAt = new Date().toISOString();
	const staged = await stageChannelAttachments(draft.attachments);
	const kept = staged && (await Promise.all(staged.map(keepChannelAttachment)));
	const sentID = await sendOutgoingMessage(draft, kept, channelID, rootID, { sendID: crypto.randomUUID(), sentAt });
	const followedRootID = rootID ?? sentID;
	return followedRootID ? { channelID, rootID: followedRootID, sentAt } : undefined;
}
