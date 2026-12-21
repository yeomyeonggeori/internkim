import { bridgeInbox, type InboxEntry } from '$lib/messenger/channel-over-bridge';
import { isCurrentMessengerScope, messengerCacheScope, requireCurrentMessengerScope, type MessengerCacheScope } from '$lib/messenger/cache-scope';
import { appendOlderInbox, keepCachedInbox } from '$lib/messenger/inbox-cache';
import { markReadThrough } from '$lib/messenger/messenger-api';
import { nothingReadInView, readInViewKeyedBy, type ReadInView } from '$lib/read-in-view';
import { heardInboxEntries } from '$lib/messenger/unread-total';
import { ownReads } from '$lib/messenger/own-reads';

export type InboxFilter = 'all' | 'unread';

const inboxReadInView = readInViewKeyedBy((entry: InboxEntry) => entry.id);
const unreadView: InboxFilter = 'unread';

class InboxFeed {
	entries = $state<InboxEntry[]>([]);
	isLoading = $state(false);
	hasLoaded = $state(false);
	error = $state('');
	hasMoreBefore = $state(false);
	isLoadingOlder = $state(false);
	hasOlderFailed = $state(false);

	private readSequence = 0;
	private readonly isUnreadOnly: boolean;
	private readonly askAgain: () => void;

	constructor(isUnreadOnly: boolean, askAgain: () => void) {
		this.isUnreadOnly = isUnreadOnly;
		this.askAgain = askAgain;
	}

	showCached(cached: InboxEntry[]): void {
		this.entries = cached;
		this.hasLoaded = true;
	}

	async load(excludeConversationIDs: ReadonlySet<string>): Promise<MessengerCacheScope | undefined> {
		const sequence = ++this.readSequence;
		this.isLoading = true;
		try {
			const scope = await messengerCacheScope();
			const askedAt = ownReads.ask();
			const answer = await bridgeInbox({ excludeConversationIDs, isUnreadOnly: this.isUnreadOnly });
			await requireCurrentMessengerScope(scope);
			if (sequence !== this.readSequence) return undefined;
			const { items, held } = ownReads.keepInInbox(this.entries, answer.entries, askedAt);
			if (held.length > 0) void ownReads.settled(held).then(this.askAgain);
			this.entries = items;
			this.hasMoreBefore = answer.hasMoreBefore;
			this.hasOlderFailed = false;
			this.hasLoaded = true;
			this.error = '';
			return scope;
		} catch (failure) {
			console.warn('the inbox did not load', failure);
			if (sequence === this.readSequence) this.error = failure instanceof Error ? failure.message : String(failure);
			return undefined;
		} finally {
			if (sequence === this.readSequence) this.isLoading = false;
		}
	}

	async loadOlder(excludeConversationIDs: ReadonlySet<string>): Promise<void> {
		const oldest = this.entries.at(-1);
		if (this.isLoading || this.isLoadingOlder || !this.hasMoreBefore || !oldest) return;
		const sequence = this.readSequence;
		this.isLoadingOlder = true;
		this.hasOlderFailed = false;
		try {
			const answer = await bridgeInbox({ until: oldest.sentAt, excludeConversationIDs, isUnreadOnly: this.isUnreadOnly });
			if (sequence !== this.readSequence || this.entries.at(-1)?.id !== oldest.id) return;
			const entries = appendOlderInbox(this.entries, answer.entries);
			this.hasMoreBefore = answer.hasMoreBefore && entries.length > this.entries.length;
			this.entries = entries;
		} catch (failure) {
			console.warn('the older inbox did not load', failure);
			if (sequence === this.readSequence) this.hasOlderFailed = true;
		} finally {
			if (sequence === this.readSequence) this.isLoadingOlder = false;
		}
	}

	showRead(isReadNow: (entry: InboxEntry) => boolean): InboxEntry[] {
		const readNow = this.entries.filter((entry) => entry.isUnread && isReadNow(entry)).map((entry) => ({ ...entry, isUnread: false }));
		if (readNow.length === 0) return [];
		const readByID = new Map(readNow.map((entry) => [entry.id, entry]));
		this.entries = this.entries.map((entry) => readByID.get(entry.id) ?? entry);
		return readNow;
	}

	reset(): void {
		this.readSequence += 1;
		this.entries = [];
		this.hasLoaded = false;
		this.isLoading = false;
		this.error = '';
		this.hasMoreBefore = false;
		this.isLoadingOlder = false;
		this.hasOlderFailed = false;
	}
}

export class MessengerInboxState {
	filter = $state<InboxFilter>('all');
	private readonly everything = new InboxFeed(false, () => void this.refresh());
	private readonly unread = new InboxFeed(true, () => void this.refresh());
	private mutedIDs = $state.raw<ReadonlySet<string>>(new Set());
	private readInView = $state.raw<ReadInView<InboxEntry>>(nothingReadInView);

	readonly visibleEntries = $derived(heardInboxEntries(this.everything.entries, this.mutedIDs));
	readonly shown = $derived(this.filter === unreadView ? this.shownUnread() : this.visibleEntries);

	private isRefreshWanted = false;
	private cacheScope: MessengerCacheScope | null = null;

	get shownFeed(): InboxFeed {
		return this.filter === unreadView ? this.unread : this.everything;
	}

	get entries(): InboxEntry[] {
		return this.everything.entries;
	}

	get hasLoaded(): boolean {
		return this.everything.hasLoaded;
	}

	get isLoading(): boolean {
		return this.everything.isLoading;
	}

	get error(): string {
		return this.everything.error;
	}

	private shownUnread(): InboxEntry[] {
		const source = this.unread.hasLoaded ? this.unread.entries : this.everything.entries;
		return inboxReadInView.shownIn(this.readInView, unreadView, heardInboxEntries(source, this.mutedIDs), (entry) => entry.isUnread);
	}

	private keepCached(): void {
		if (!this.cacheScope || !isCurrentMessengerScope(this.cacheScope)) return;
		keepCachedInbox(this.cacheScope, this.everything.entries);
	}

	showOnly(filter: InboxFilter): void {
		this.filter = filter;
		this.forgetReadInView();
		if (filter === unreadView) void this.unread.load(this.mutedIDs);
	}

	forgetReadInView(): void {
		this.readInView = nothingReadInView;
	}

	setMuted(mutedIDs: ReadonlySet<string>): void {
		this.mutedIDs = mutedIDs;
	}

	showCached(scope: MessengerCacheScope, cached: InboxEntry[] | undefined): void {
		if (this.everything.hasLoaded || !cached?.length) return;
		this.cacheScope = scope;
		this.everything.showCached(cached);
	}

	async load(): Promise<void> {
		const excluded = new Set(this.mutedIDs);
		const [scope] = await Promise.all([
			this.everything.load(excluded),
			this.filter === unreadView || this.unread.hasLoaded ? this.unread.load(excluded) : undefined
		]);
		if (!scope) return;
		this.cacheScope = scope;
		this.keepCached();
	}

	loadOlder = (): Promise<void> => this.shownFeed.loadOlder(new Set(this.mutedIDs));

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
		const readNow = [...this.everything.showRead(isReadNow), ...this.unread.showRead(isReadNow)];
		if (readNow.length === 0) return;
		if (this.filter === unreadView) {
			this.readInView = readNow.reduce((readInView, entry) => inboxReadInView.keep(readInView, unreadView, entry), this.readInView);
		}
		this.keepCached();
	}

	async refresh(): Promise<void> {
		if (this.everything.isLoading) {
			this.isRefreshWanted = true;
			return;
		}
		do {
			this.isRefreshWanted = false;
			await this.load();
		} while (this.isRefreshWanted);
	}

	reset(): void {
		this.everything.reset();
		this.unread.reset();
		this.isRefreshWanted = false;
		this.cacheScope = null;
		this.mutedIDs = new Set();
		this.readInView = nothingReadInView;
	}
}
