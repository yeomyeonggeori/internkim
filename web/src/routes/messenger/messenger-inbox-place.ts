import type { ChannelSummary } from '$lib/components/channel/channel-api';
import type { InboxEntry } from '$lib/messenger/channel-over-bridge';

export type InboxPlace =
	| { kind: 'direct'; personName: string }
	| { kind: 'thread'; channelName: string; isPrivate: boolean }
	| { kind: 'channel'; channelName: string; isPrivate: boolean };

export function inboxPlaceOf(entry: InboxEntry, conversation: ChannelSummary | undefined): InboxPlace | undefined {
	if (!conversation) return undefined;
	if (conversation.kind === 'dm') return { kind: 'direct', personName: entry.sender.name || conversation.name };
	const isPrivate = conversation.isPrivate ?? false;
	if (!entry.threadRootId) return { kind: 'channel', channelName: conversation.name, isPrivate };
	return { kind: 'thread', channelName: conversation.name, isPrivate };
}

export function inboxThreadRootOf(
	entry: InboxEntry,
	conversation: ChannelSummary | undefined,
	opensChannelMessageAsThread: boolean
): string | undefined {
	if (opensChannelMessageAsThread && conversation?.kind === 'group') return entry.threadRootId ?? entry.id;
	return entry.threadRootId;
}
