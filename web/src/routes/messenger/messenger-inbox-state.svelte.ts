import { bridgeInbox, type InboxEntry } from '$lib/messenger/channel-over-bridge';
import { isCurrentMessengerScope, messengerCacheScope, requireCurrentMessengerScope, type MessengerCacheScope } from '$lib/messenger/cache-scope';
import { appendOlderInbox, keepCachedInbox } from '$lib/messenger/inbox-cache';
import { markReadThrough } from '$lib/messenger/messenger-api';
import { nothingReadInView, readInViewKeyedBy, type ReadInView } from '$lib/read-in-view';
import { heardInboxEntries } from '$lib/messenger/unread-total';

export type InboxFilter = 'all' | 'unread';

const inboxReadInView = readInViewKeyedBy((entry: InboxEntry) => entry.id);
const unreadView: InboxFilter = 'unread';

export class MessengerInboxState {
	entries = $state<InboxEntry[]>([]);
	isLoading = $state(false);
	hasLoaded = $state(false);
	error = $state('');
	filter = $state<InboxFilter>('all');
	hasMoreBefore = $state(false);
	isLoadingOlder = $state(false);
	private mutedIDs = $state.raw<ReadonlySet<string>>(new Set());
	private readInView = $state.raw<ReadInView<InboxEntry>>(nothingReadInView);

	readonly visibleEntries = $derived(heardInboxEntries(this.entries, this.mutedIDs));
	readonly shown = $derived(
		this.filter === unreadView ? inboxReadInView.shownIn(this.readInView, unreadView, this.visibleEntries, (entry) => entry.isUnread) : this.visibleEntries
	);

	private readSequence = 0;
	private isRefreshWanted = false;
	private cacheScope: MessengerCacheScope | null = null;

	private keepCached(): void {
		if (!this.cacheScope || !isCurrentMessengerScope(this.cacheScope)) return;
		keepCachedInbox(this.cacheScope, this.entries);
	}

	showOnly(filter: InboxFilter): void {
		this.filter = filter;
		this.forgetReadInView();
	}

	forgetReadInView(): void {
		this.readInView = nothingReadInView;
	}

	setMuted(mutedIDs: ReadonlySet<string>): void {
		this.mutedIDs = mutedIDs;
	}

	showCached(scope: MessengerCacheScope, cached: InboxEntry[] | undefined): void {
		if (this.hasLoaded || !cached?.length) return;
		this.cacheScope = scope;
		this.entries = cached;
		this.hasLoaded = true;
	}

	async load(): Promise<void> {
		const sequence = ++this.readSequence;
		const excluded = new Set(this.mutedIDs);
		this.isLoading = true;
		try {
			const scope = await messengerCacheScope();
			const answer = await bridgeInbox(undefined, excluded);
			await requireCurrentMessengerScope(scope);
			if (sequence !== this.readSequence) return;
			this.cacheScope = scope;
			this.entries = answer.entries;
			this.hasMoreBefore = answer.hasMoreBefore;
			this.hasLoaded = true;
			this.error = '';
			this.keepCached();
		} catch (failure) {
			console.warn('the inbox did not load', failure);
			if (sequence === this.readSequence) this.error = failure instanceof Error ? failure.message : String(failure);
		} finally {
			if (sequence === this.readSequence) this.isLoading = false;
		}
	}

	async loadOlder(): Promise<void> {
		const oldest = this.entries.at(-1);
		if (this.isLoading || this.isLoadingOlder || !this.hasMoreBefore || !oldest) return;
		const sequence = this.readSequence;
		const excluded = new Set(this.mutedIDs);
		this.isLoadingOlder = true;
		try {
			const answer = await bridgeInbox(oldest.sentAt, excluded);
			if (sequence !== this.readSequence || this.entries.at(-1)?.id !== oldest.id) return;
			this.entries = appendOlderInbox(this.entries, answer.entries);
			this.hasMoreBefore = answer.hasMoreBefore;
		} catch (failure) {
			console.warn('the older inbox did not load', failure);
		} finally {
			this.isLoadingOlder = false;
		}
	}

	async markRead(chosen: InboxEntry): Promise<void> {
		if (!chosen.isUnread) return;
		const chosenAt = Date.parse(chosen.sentAt);
		this.showRead(
			(entry) =>
				entry.conversationID === chosen.conversationID &&
				entry.threadRootId === chosen.threadRootId &&
				(entry.id === chosen.id || (!Number.isNaN(chosenAt) && Date.parse(entry.sentAt) <= chosenAt))
		);
		await markReadThrough(chosen.conversationID, chosen.id, chosen.threadRootId);
	}

	showReadThrough(conversationID: string, threadRootID?: string): void {
		this.showRead((entry) => entry.conversationID === conversationID && entry.threadRootId === threadRootID);
	}

	private showRead(isReadNow: (entry: InboxEntry) => boolean): void {
		const readNow = this.entries.filter((entry) => entry.isUnread && isReadNow(entry)).map((entry) => ({ ...entry, isUnread: false }));
		if (readNow.length === 0) return;
		const readByID = new Map(readNow.map((entry) => [entry.id, entry]));
		this.entries = this.entries.map((entry) => readByID.get(entry.id) ?? entry);
		if (this.filter === unreadView) {
			this.readInView = readNow.reduce((readInView, entry) => inboxReadInView.keep(readInView, unreadView, entry), this.readInView);
		}
		this.keepCached();
	}

	async refresh(): Promise<void> {
		if (this.isLoading) {
			this.isRefreshWanted = true;
			return;
		}
		do {
			this.isRefreshWanted = false;
			await this.load();
		} while (this.isRefreshWanted);
	}

	reset(): void {
		this.readSequence += 1;
		this.isRefreshWanted = false;
		this.cacheScope = null;
		this.entries = [];
		this.mutedIDs = new Set();
		this.readInView = nothingReadInView;
		this.hasLoaded = false;
		this.isLoading = false;
		this.isLoadingOlder = false;
		this.hasMoreBefore = false;
		this.error = '';
	}

}
