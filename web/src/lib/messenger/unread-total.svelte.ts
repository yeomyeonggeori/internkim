import { untrack } from 'svelte';
import { messageArrivedEventKind, type CompanyEvent } from '$lib/company-event';
import { onCompanyEvent } from '$lib/host-bridge';
import { isSupabaseConfigured } from '$lib/supabase';
import { withoutBlockedDirectMessages } from './blocked-direct-messages';
import { blockedMembers } from './blocked-members.svelte';
import {
	adoptRememberedMessengerScope,
	messengerCacheScope,
	onMessengerCacheReset,
	requireCurrentMessengerScope
} from './cache-scope';
import type { InboxEntry } from './channel-over-bridge';
import { conversationList } from './conversation-list.svelte';
import { keepCachedInbox, readCachedInbox } from './inbox-cache';
import { isAgentDirectMessage } from './agent-direct-message';
import { entryRead, inboxChanges, inboxContextKey } from './inbox-changes';
import { agentUnreadBySession, agentUnreadCount, latestUnreadAgentSession, messengerUnreadTotal } from './unread-total';
import { temporarySessions } from './temporary-sessions.svelte';

type OpenMessenger = {
	inboxEntries: () => InboxEntry[] | undefined;
	mutedIDs: () => ReadonlySet<string>;
};

class MessengerUnread {
	private inboxEntries = $state.raw<InboxEntry[]>([]);
	private mutedIDs = $state.raw<ReadonlySet<string>>(new Set());
	private readonly heard = $derived(withoutBlockedDirectMessages(conversationList.conversations, this.inboxEntries, blockedMembers.memberIDs));
	readonly total = $derived(messengerUnreadTotal(this.heard.conversations, this.heard.inboxEntries, this.mutedIDs));
	readonly agentTotal = $derived(agentUnreadCount(conversationList.conversations, this.inboxEntries, temporarySessions.rootIDs));
	readonly agentSessions = $derived(agentUnreadBySession(conversationList.conversations, this.inboxEntries, temporarySessions.rootIDs));
	readonly latestAgentSession = $derived(latestUnreadAgentSession(conversationList.conversations, this.inboxEntries, temporarySessions.rootIDs));
	arrivals = $state(0);

	private stopFollowing: (() => void) | null = null;
	private openMessengers = 0;
	private reading: Promise<void> | null = null;
	private isRereadWanted = false;
	private hasReadMuted = false;
	hasCounted = $state(false);

	follow = (): void => {
		if (this.stopFollowing) return;
		const stopList = conversationList.follow();
		const stopCountingArrivals = this.countArrivals();
		const stopResets = onMessengerCacheReset(this.startOver);
		const stopArrivals = isSupabaseConfigured() ? onCompanyEvent(this.rereadOnArrival) : () => {};
		this.stopFollowing = () => {
			stopList();
			stopCountingArrivals();
			stopResets();
			stopArrivals();
		};
		void this.showRemembered().then(this.reread);
		void blockedMembers.load();
	};

	forget = (): void => {
		this.stopFollowing?.();
		this.stopFollowing = null;
		this.clear();
	};

	showMessengerInbox = (inboxEntries: InboxEntry[]): void => {
		const agentIDs = new Set(conversationList.conversations.filter(isAgentDirectMessage).map((conversation) => conversation.id));
		const isAgentEntry = (entry: InboxEntry) => agentIDs.has(entry.conversationID);
		this.inboxEntries = [...inboxEntries.filter((entry) => !isAgentEntry(entry)), ...this.inboxEntries.filter(isAgentEntry)];
	};

	showReadThrough = (conversationID: string, threadRootID: string | undefined, writing: Promise<unknown>): void => {
		const contextKey = inboxContextKey(conversationID, threadRootID);
		inboxChanges.make(contextKey, entryRead, writing).catch(() => this.reread());
		this.inboxEntries = inboxChanges.applyTo(this.inboxEntries, contextKey, entryRead);
	};

	showMuted = (mutedIDs: ReadonlySet<string>): void => {
		this.mutedIDs = mutedIDs;
		this.hasReadMuted = true;
	};

	leaveReadingToMessenger = (): (() => void) => {
		this.openMessengers += 1;
		return () => {
			this.openMessengers -= 1;
		};
	};

	private countArrivals(): () => void {
		return $effect.root(() => {
			let countedTotal: number | undefined;
			$effect(() => {
				const total = this.total;
				const isCounting = conversationList.hasReadWhole && this.hasCounted;
				if (isCounting && countedTotal !== undefined && total > countedTotal) untrack(() => (this.arrivals += 1));
				countedTotal = isCounting ? total : undefined;
			});
		});
	}

	private startOver = (): void => {
		this.clear();
		if (this.openMessengers === 0) void this.reread();
	};

	private clear(): void {
		this.inboxEntries = [];
		this.mutedIDs = new Set();
		this.hasReadMuted = false;
		this.hasCounted = false;
	}

	private rereadOnArrival = (event: CompanyEvent): void => {
		if (event.kind !== messageArrivedEventKind || !event.conversationID || this.openMessengers > 0) return;
		if (conversationList.isNotMine(event.conversationID)) return;
		void this.reread();
	};

	private reread = (): Promise<void> => {
		if (this.reading) {
			this.isRereadWanted = true;
			return this.reading;
		}
		this.reading = this.readUntilSettled().finally(() => {
			this.reading = null;
		});
		return this.reading;
	};

	private async readUntilSettled(): Promise<void> {
		do {
			this.isRereadWanted = false;
			await this.read();
		} while (this.isRereadWanted);
	}

	private async showRemembered(): Promise<void> {
		try {
			const remembered = await adoptRememberedMessengerScope();
			if (!remembered || this.openMessengers > 0 || !isSupabaseConfigured()) return;
			this.inboxEntries = readCachedInbox(remembered) ?? [];
		} catch (failure) {
			console.warn('the rail did not show the unread messages this device remembers', failure);
		}
	}

	private async readMutedOnce(): Promise<ReadonlySet<string> | undefined> {
		if (!isSupabaseConfigured() || this.hasReadMuted) return undefined;
		try {
			return await readMutedIDs();
		} catch (failure) {
			console.warn('the rail counts muted conversations because it did not read which are muted', failure);
			return undefined;
		}
	}

	private askInbox(mutedIDs: ReadonlySet<string>): Promise<{ items: InboxEntry[]; changedKeys: string[] }> {
		if (!isSupabaseConfigured()) return Promise.resolve({ items: this.inboxEntries, changedKeys: [] });
		return inboxChanges.asking(() => readInboxEntries(mutedIDs), (entries) => entries);
	}

	private async read(): Promise<void> {
		if (this.openMessengers > 0) return;
		try {
			const scope = await messengerCacheScope();
			if (this.openMessengers > 0) return;
			const mutedIDs = await this.readMutedOnce();
			if (this.openMessengers > 0) return;
			const activeMuted = mutedIDs ?? this.mutedIDs;
			const { items: inboxEntries, changedKeys } = await this.askInbox(activeMuted);
			await requireCurrentMessengerScope(scope);
			if (this.openMessengers > 0) return;
			if (mutedIDs) this.showMuted(mutedIDs);
			if (changedKeys.length > 0) void inboxChanges.settled(changedKeys).then(this.reread);
			this.inboxEntries = inboxEntries;
			this.hasCounted = true;
			if (isSupabaseConfigured()) keepCachedInbox(scope, inboxEntries);
		} catch (failure) {
			console.warn('the rail did not count the unread messages', failure);
		}
	}
}

export const messengerUnread = new MessengerUnread();

async function readInboxEntries(mutedIDs: ReadonlySet<string>): Promise<InboxEntry[]> {
	const { bridgeInbox } = await import('./channel-over-bridge');
	return (await bridgeInbox({ excludeConversationIDs: mutedIDs })).entries;
}

async function readMutedIDs(): Promise<ReadonlySet<string>> {
	const { mutedConversations } = await import('$lib/notifications/muted-conversations');
	return mutedConversations();
}

export function countUnreadFromOpenMessenger(open: OpenMessenger): void {
	let isInitialMuted = true;

	$effect(() => messengerUnread.leaveReadingToMessenger());

	$effect(() => {
		const inboxEntries = open.inboxEntries();
		if (inboxEntries) untrack(() => messengerUnread.showMessengerInbox(inboxEntries));
	});

	$effect(() => {
		const mutedIDs = open.mutedIDs();
		if (isInitialMuted) {
			isInitialMuted = false;
			return;
		}
		messengerUnread.showMuted(mutedIDs);
	});
}
