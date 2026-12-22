import { isAgentDirectMessage, leftOutOfMessenger } from './agent-direct-message';
import type { ChannelSummary } from '$lib/components/channel/channel-api';
import type { InboxEntry } from './channel-over-bridge';
import { shownConversations } from './hidden-direct-messages';
import type { MessengerReadCount } from './messenger-api';

export type UnreadInboxEntry = Pick<InboxEntry, 'conversationID' | 'isUnread' | 'threadRootId'>;

export type SessionInboxEntry = UnreadInboxEntry & Pick<InboxEntry, 'id'>;

type UnreadInboxCounts = { rootByConversation: Map<string, number>; threadByConversation: Map<string, number> };

const nobodyLeftOut: ReadonlySet<string> = new Set();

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
	const inboxCounts = unreadInboxCounts(inboxEntries, leftOut);
	const { rootByConversation, threadByConversation } = inboxCounts;
	const knownIDs = new Set(conversations.map((conversation) => conversation.id));

	let total = 0;
	let isAtLeast = false;
	for (const conversation of heard) {
		total += conversationUnreadCount(conversation, inboxCounts);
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

function sessionRootIDOf(entry: SessionInboxEntry): string {
	return entry.threadRootId ?? entry.id;
}

export function agentUnreadCount(
	conversations: readonly ChannelSummary[],
	inboxEntries: readonly SessionInboxEntry[],
	temporaryRootIDs: ReadonlySet<string>
): number {
	const agentConversation = conversations.find(isAgentDirectMessage);
	if (!agentConversation) return 0;
	const agentEntries = inboxEntries.filter(
		(entry) => entry.conversationID === agentConversation.id && !temporaryRootIDs.has(sessionRootIDOf(entry))
	);
	return conversationUnreadCount(agentConversation, unreadInboxCounts(agentEntries, nobodyLeftOut));
}

function unreadSessionEntries<T extends SessionInboxEntry>(
	conversations: readonly ChannelSummary[],
	inboxEntries: readonly T[],
	temporaryRootIDs: ReadonlySet<string>
): T[] {
	const agentConversation = conversations.find(isAgentDirectMessage);
	if (!agentConversation) return [];
	return inboxEntries.filter(
		(entry) => entry.isUnread && entry.conversationID === agentConversation.id && !temporaryRootIDs.has(sessionRootIDOf(entry))
	);
}

export function agentUnreadBySession(
	conversations: readonly ChannelSummary[],
	inboxEntries: readonly SessionInboxEntry[],
	temporaryRootIDs: ReadonlySet<string>
): ReadonlyMap<string, number> {
	const unreadBySession = new Map<string, number>();
	for (const entry of unreadSessionEntries(conversations, inboxEntries, temporaryRootIDs)) {
		const sessionRootID = sessionRootIDOf(entry);
		unreadBySession.set(sessionRootID, (unreadBySession.get(sessionRootID) ?? 0) + 1);
	}
	return unreadBySession;
}

export function latestUnreadAgentSession(
	conversations: readonly ChannelSummary[],
	inboxEntries: readonly (SessionInboxEntry & Pick<InboxEntry, 'sentAt'>)[],
	temporaryRootIDs: ReadonlySet<string>
): string | undefined {
	const latest = unreadSessionEntries(conversations, inboxEntries, temporaryRootIDs)
		.toSorted((first, second) => Date.parse(second.sentAt) - Date.parse(first.sentAt))
		.at(0);
	return latest && sessionRootIDOf(latest);
}

function conversationUnreadCount(conversation: ChannelSummary, inboxCounts: UnreadInboxCounts): number {
	const rootFromRelay = unreadCountOf(conversation.unread);
	const rootFromInbox = inboxCounts.rootByConversation.get(conversation.id) ?? 0;
	const threadsFromInbox = inboxCounts.threadByConversation.get(conversation.id) ?? 0;
	return Math.max(rootFromRelay, rootFromInbox) + threadsFromInbox;
}

function unreadInboxCounts(inboxEntries: readonly UnreadInboxEntry[], mutedIDs: ReadonlySet<string>): UnreadInboxCounts {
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
