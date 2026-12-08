import type { ChannelSummary } from '$lib/components/channel/channel-api';
import type { InboxEntry } from './channel-over-bridge';
import { shownConversations } from './hidden-direct-messages';
import type { MessengerReadCount } from './messenger-api';

export type UnreadInboxEntry = Pick<InboxEntry, 'conversationID' | 'isUnread'>;

export function messengerUnreadTotal(
	conversations: ChannelSummary[],
	inboxEntries: UnreadInboxEntry[],
	mutedIDs: ReadonlySet<string>
): number {
	const heard = shownConversations(conversations).filter((conversation) => !mutedIDs.has(conversation.id));
	const unreadByConversation = unreadInboxCounts(inboxEntries, mutedIDs);
	const knownIDs = new Set(conversations.map((conversation) => conversation.id));

	const fromConversations = heard.reduce(
		(sum, conversation) => sum + Math.max(unreadCountOf(conversation.unread), unreadByConversation.get(conversation.id) ?? 0),
		0
	);
	const fromUnlisted = [...unreadByConversation].reduce(
		(sum, [conversationID, count]) => sum + (knownIDs.has(conversationID) ? 0 : count),
		0
	);
	return fromConversations + fromUnlisted;
}

function unreadInboxCounts(inboxEntries: UnreadInboxEntry[], mutedIDs: ReadonlySet<string>): Map<string, number> {
	const counts = new Map<string, number>();
	for (const entry of inboxEntries) {
		if (!entry.isUnread || mutedIDs.has(entry.conversationID)) continue;
		counts.set(entry.conversationID, (counts.get(entry.conversationID) ?? 0) + 1);
	}
	return counts;
}

function unreadCountOf(unread: MessengerReadCount | undefined): number {
	if (!unread || unread.status === 'unknown') return 0;
	return Math.max(unread.value, 0);
}
