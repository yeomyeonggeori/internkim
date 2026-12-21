import { leftOutOfMessenger } from './agent-direct-message';
import type { ChannelSummary } from '$lib/components/channel/channel-api';
import type { InboxEntry } from './channel-over-bridge';
import { shownConversations } from './hidden-direct-messages';
import type { MessengerReadCount } from './messenger-api';

export type UnreadInboxEntry = Pick<InboxEntry, 'conversationID' | 'isUnread' | 'threadRootId'>;

export function heardInboxEntries<T extends Pick<InboxEntry, 'conversationID'>>(
	entries: readonly T[],
	mutedIDs: ReadonlySet<string>
): T[] {
	if (mutedIDs.size === 0) return [...entries];
	return entries.filter((entry) => !mutedIDs.has(entry.conversationID));
}

export type KnownMessengerReadCount = { status: 'exact' | 'at_least'; value: number };

export function messengerUnreadCount(
	conversations: ChannelSummary[],
	inboxEntries: UnreadInboxEntry[],
	mutedIDs: ReadonlySet<string>
): KnownMessengerReadCount {
	const leftOut = leftOutOfMessenger(conversations, mutedIDs);
	const heard = shownConversations(conversations).filter((conversation) => !leftOut.has(conversation.id));
	const { rootByConversation, threadByConversation } = unreadInboxCounts(inboxEntries, leftOut);
	const knownIDs = new Set(conversations.map((conversation) => conversation.id));

	let total = 0;
	let isAtLeast = false;
	for (const conversation of heard) {
		const rootFromRelay = unreadCountOf(conversation.unread);
		const rootFromInbox = rootByConversation.get(conversation.id) ?? 0;
		const threadsFromInbox = threadByConversation.get(conversation.id) ?? 0;
		total += Math.max(rootFromRelay, rootFromInbox) + threadsFromInbox;
		if (conversation.unread?.status === 'at_least' && conversation.unread.value > 0) {
			isAtLeast = true;
		}
	}
	for (const [conversationID, count] of rootByConversation) {
		if (!knownIDs.has(conversationID)) total += count;
	}
	for (const [conversationID, count] of threadByConversation) {
		if (!knownIDs.has(conversationID)) total += count;
	}
	return { status: isAtLeast ? 'at_least' : 'exact', value: total };
}

export function messengerUnreadTotal(
	conversations: ChannelSummary[],
	inboxEntries: UnreadInboxEntry[],
	mutedIDs: ReadonlySet<string>
): number {
	return messengerUnreadCount(conversations, inboxEntries, mutedIDs).value;
}

function unreadInboxCounts(
	inboxEntries: UnreadInboxEntry[],
	mutedIDs: ReadonlySet<string>
): { rootByConversation: Map<string, number>; threadByConversation: Map<string, number> } {
	const rootByConversation = new Map<string, number>();
	const threadByConversation = new Map<string, number>();
	for (const entry of heardInboxEntries(inboxEntries, mutedIDs)) {
		if (!entry.isUnread) continue;
		const bucket = entry.threadRootId ? threadByConversation : rootByConversation;
		bucket.set(entry.conversationID, (bucket.get(entry.conversationID) ?? 0) + 1);
	}
	return { rootByConversation, threadByConversation };
}

function unreadCountOf(unread: MessengerReadCount | undefined): number {
	if (!unread || unread.status === 'unknown') return 0;
	return Math.max(unread.value, 0);
}
