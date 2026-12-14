import type { InboxEntry } from './channel-over-bridge';
import { inboxStorageKey, rememberedScopeKey, type MessengerCacheScope } from './cache-scope';

export const INBOX_PAGE_SIZE = 50;

export function readCachedInbox(scope: MessengerCacheScope): InboxEntry[] | undefined {
	try {
		if (typeof localStorage === 'undefined') return undefined;
		const cached: unknown = JSON.parse(localStorage.getItem(inboxStorageKey(scope)) ?? 'null');
		return Array.isArray(cached) ? (cached as InboxEntry[]) : undefined;
	} catch {
		return undefined;
	}
}

export function remembersEmptyInbox(): boolean {
	const key = rememberedScopeKey();
	return key !== '' && readCachedInbox({ key, generation: 0 })?.length === 0;
}

export function keepCachedInbox(scope: MessengerCacheScope, entries: InboxEntry[]): void {
	try {
		if (typeof localStorage !== 'undefined') localStorage.setItem(inboxStorageKey(scope), JSON.stringify(entries.slice(0, INBOX_PAGE_SIZE)));
	} catch (refusal) {
		console.warn('the messenger could not keep its inbox on this device', refusal);
	}
}

export function appendOlderInbox(current: InboxEntry[], older: InboxEntry[]): InboxEntry[] {
	const shownIDs = new Set(current.map((entry) => entry.id));
	const shownThreadRoots = new Set(
		current.filter((entry) => entry.reason === 'thread_reply' && entry.threadRootId).map((entry) => entry.threadRootId!)
	);
	return [
		...current,
		...older.filter((entry) => {
			if (shownIDs.has(entry.id)) return false;
			if (entry.reason === 'thread_reply' && entry.threadRootId && shownThreadRoots.has(entry.threadRootId)) return false;
			return true;
		})
	];
}
