import { OwnChanges, type Change } from '$lib/own-changes';
import type { InboxEntry } from './channel-over-bridge';

export function inboxContextKey(conversationID: string, threadRootID?: string): string {
	return `${conversationID} ${threadRootID ?? ''}`;
}

export const inboxChanges = new OwnChanges<InboxEntry>((entry) => inboxContextKey(entry.conversationID, entry.threadRootId));

export const entryRead: Change<InboxEntry> = (entry) => (entry.isUnread ? { ...entry, isUnread: false } : entry);

export function entriesReadThrough(chosen: InboxEntry): Change<InboxEntry> {
	const chosenAt = Date.parse(chosen.sentAt);
	return (entry) => (entry.id === chosen.id || Date.parse(entry.sentAt) <= chosenAt ? entryRead(entry) : entry);
}
