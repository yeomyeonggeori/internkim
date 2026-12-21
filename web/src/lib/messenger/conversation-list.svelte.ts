import type { ChannelSummary } from '$lib/components/channel/channel-api';
import { messageArrivedEventKind, type CompanyEvent } from '$lib/company-event';
import { HostUnreachableError, onCompanyEvent } from '$lib/host-bridge';
import { isSupabaseConfigured } from '$lib/supabase';
import {
	adoptRememberedMessengerScope,
	isCurrentMessengerScope,
	messengerCacheScope,
	MessengerScopeMoved,
	onMessengerCacheReset,
	requireCurrentMessengerScope,
	type MessengerCacheScope
} from './cache-scope';
import { isRelayResumed } from './relay-resumed';
import { isChannelChange } from './channel-change';
import { keepCachedConversations, readCachedConversations } from './conversation-list-cache';
import { withConversationsReread } from './conversation-list-reread';
import { ownReads, type AskedAt, type ReadContext } from './own-reads';

type ConversationListFailure = 'offline' | 'unreadable';

type ReadList = { scope: MessengerCacheScope; conversations: ChannelSummary[]; askedAt: AskedAt };

const wholeReadAttempts = 2;

class ConversationList {
	conversations = $state.raw<ChannelSummary[]>([]);
	hasArrived = $state(false);
	hasReadWhole = $state(false);
	failure = $state<ConversationListFailure | undefined>(undefined);
	isReadingWhole = $state(false);

	private scope: MessengerCacheScope | null = null;
	private generation = 0;
	private wholeRead: Promise<void> | null = null;
	private changedRead: Promise<void> | null = null;
	private readonly wanted = new Set<string>();
	private readonly notMine = new Set<string>();
	private followers = 0;
	private stopFollowing = (): void => {};

	follow = (): (() => void) => {
		this.followers += 1;
		if (this.followers === 1) this.startFollowing();
		return () => {
			this.followers -= 1;
			if (this.followers === 0) this.stopFollowing();
		};
	};

	has = (conversationID: string): boolean => this.conversations.some((conversation) => conversation.id === conversationID);

	isNotMine = (conversationID: string): boolean => this.notMine.has(conversationID);

	readWhole = (): Promise<void> => {
		this.wholeRead ??= this.readWholeNow().finally(() => {
			this.wholeRead = null;
		});
		return this.wholeRead;
	};

	readChanged = (conversationIDs: readonly string[]): Promise<void> => {
		for (const conversationID of conversationIDs) this.wanted.add(conversationID);
		this.changedRead ??= this.readChangedUntilSettled().finally(() => {
			this.changedRead = null;
		});
		return this.changedRead;
	};

	change = (conversationID: string, change: Partial<ChannelSummary>): void => {
		this.show(this.conversations.map((conversation) => (conversation.id === conversationID ? { ...conversation, ...change } : conversation)));
	};

	remove = (conversationID: string): void => {
		this.show(this.conversations.filter((conversation) => conversation.id !== conversationID));
	};

	private startFollowing(): void {
		const stopResets = onMessengerCacheReset(this.startOver);
		const stopEvents = isSupabaseConfigured() ? onCompanyEvent(this.followEvent) : () => {};
		this.stopFollowing = () => {
			stopResets();
			stopEvents();
		};
		void this.showRemembered().then(this.readWhole);
	}

	private startOver = (): void => {
		this.generation += 1;
		this.scope = null;
		this.conversations = [];
		this.hasArrived = false;
		this.hasReadWhole = false;
		this.failure = undefined;
		this.isReadingWhole = false;
		this.wholeRead = null;
		this.changedRead = null;
		this.wanted.clear();
		this.notMine.clear();
		void this.readWhole();
	};

	private followEvent = (event: CompanyEvent): void => {
		if (isRelayResumed(event)) {
			void this.readWhole();
			return;
		}
		const conversationID = event.conversationID;
		if (!conversationID) return;
		if (isChannelChange(event)) {
			this.notMine.delete(conversationID);
			void this.readChanged([conversationID]);
			return;
		}
		if (event.kind !== messageArrivedEventKind || this.notMine.has(conversationID)) return;
		void this.readChanged([conversationID]).then(() => {
			if (!this.has(conversationID)) this.notMine.add(conversationID);
		});
	};

	private async showRemembered(): Promise<void> {
		const remembered = await adoptRememberedMessengerScope().catch((failure: unknown) => {
			console.warn('the conversation list this device keeps was not shown', failure);
			return null;
		});
		if (!remembered || this.hasArrived) return;
		this.scope = remembered;
		const kept = readCachedConversations(remembered);
		if (kept.length === 0) return;
		this.conversations = kept;
		this.hasArrived = true;
	}

	private async readWholeNow(attemptsLeft = wholeReadAttempts): Promise<void> {
		const generation = this.generation;
		this.isReadingWhole = true;
		try {
			const { scope, conversations, askedAt } = await readList();
			if (generation !== this.generation) return;
			this.scope = scope;
			this.failure = undefined;
			this.hasReadWhole = true;
			this.show(this.keepOwnReads(conversations, askedAt));
		} catch (failure) {
			if (generation !== this.generation) return;
			if (failure instanceof MessengerScopeMoved && attemptsLeft > 1) return this.readWholeNow(attemptsLeft - 1);
			this.failure = failure instanceof HostUnreachableError ? 'offline' : 'unreadable';
			console.warn('the conversation list was not read', failure);
		} finally {
			if (generation === this.generation) this.isReadingWhole = false;
		}
	}

	private async readChangedUntilSettled(): Promise<void> {
		while (this.wanted.size > 0) {
			const asked = [...this.wanted];
			this.wanted.clear();
			await this.readChangedNow(asked);
		}
	}

	private async readChangedNow(asked: string[]): Promise<void> {
		const generation = this.generation;
		try {
			const { conversations, askedAt } = await readList(asked);
			if (generation !== this.generation) return;
			if (this.failure) void this.readWhole();
			this.show(withConversationsReread(this.conversations, asked, this.keepOwnReads(conversations, askedAt)));
		} catch (failure) {
			console.warn('the conversations an event named were not read again', asked, failure);
		}
	}

	private keepOwnReads(answered: ChannelSummary[], askedAt: AskedAt): ChannelSummary[] {
		const { items, held } = ownReads.keepInConversations(this.conversations, answered, askedAt);
		if (held.length > 0) void ownReads.settled(held).then(() => this.readChanged(conversationIDsOf(held)));
		return items;
	}

	private show(conversations: ChannelSummary[]): void {
		this.conversations = conversations;
		this.hasArrived = true;
		if (this.scope && isCurrentMessengerScope(this.scope)) keepCachedConversations(this.scope, conversations);
	}
}

async function readList(conversationIDs?: readonly string[]): Promise<ReadList> {
	const scope = await messengerCacheScope();
	const { fetchConversations } = await import('$lib/components/channel/channel-api');
	const askedAt = ownReads.ask();
	const conversations = await fetchConversations(conversationIDs);
	await requireCurrentMessengerScope(scope);
	return { scope, conversations, askedAt };
}

function conversationIDsOf(contexts: readonly ReadContext[]): string[] {
	return contexts.map((context) => context.conversationID);
}

export const conversationList = new ConversationList();
