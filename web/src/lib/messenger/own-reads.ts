import type { ChannelSummary } from '$lib/components/channel/channel-api';
import type { InboxEntry } from './channel-over-bridge';
import type { MessengerReadCount } from './messenger-api';

export type ReadContext = { conversationID: string; threadRootID?: string };

export type AskedAt = number;

export type KeptReads<Item> = { items: Item[]; held: ReadContext[] };

export class OwnReads {
	private clock = 0;
	private readonly writing = new Map<string, number>();
	private readonly settledAt = new Map<string, number>();
	private readonly waiting = new Map<string, (() => void)[]>();

	ask = (): AskedAt => ++this.clock;

	record = async (context: ReadContext, write: () => Promise<void>): Promise<void> => {
		const key = keyOf(context);
		this.writing.set(key, (this.writing.get(key) ?? 0) + 1);
		try {
			await write();
		} finally {
			this.settle(key);
		}
	};

	settled = async (contexts: readonly ReadContext[]): Promise<void> => {
		await Promise.all(contexts.map((context) => this.settledOne(keyOf(context))));
	};

	keepInConversations(current: readonly ChannelSummary[], answered: readonly ChannelSummary[], askedAt: AskedAt): KeptReads<ChannelSummary> {
		const currentByID = new Map(current.map((conversation) => [conversation.id, conversation]));
		const held: ReadContext[] = [];
		const items = answered.map((conversation) => {
			const local = currentByID.get(conversation.id);
			const context = { conversationID: conversation.id };
			if (!local || isSameCount(local.unread, conversation.unread) || !this.outlasts(context, askedAt)) return conversation;
			held.push(context);
			return { ...conversation, unread: local.unread };
		});
		return { items, held };
	}

	keepInInbox(current: readonly InboxEntry[], answered: readonly InboxEntry[], askedAt: AskedAt): KeptReads<InboxEntry> {
		const readHereIDs = new Set(current.filter((entry) => !entry.isUnread).map((entry) => entry.id));
		const held = new Map<string, ReadContext>();
		const items = answered.map((entry) => {
			const context = { conversationID: entry.conversationID, threadRootID: entry.threadRootId };
			if (!entry.isUnread || !readHereIDs.has(entry.id) || !this.outlasts(context, askedAt)) return entry;
			held.set(keyOf(context), context);
			return { ...entry, isUnread: false };
		});
		return { items, held: [...held.values()] };
	}

	private outlasts(context: ReadContext, askedAt: AskedAt): boolean {
		const key = keyOf(context);
		return this.writing.has(key) || (this.settledAt.get(key) ?? 0) > askedAt;
	}

	private settledOne(key: string): Promise<void> {
		if (!this.writing.has(key)) return Promise.resolve();
		return new Promise((resolve) => this.waiting.set(key, [...(this.waiting.get(key) ?? []), resolve]));
	}

	private settle(key: string): void {
		this.settledAt.set(key, ++this.clock);
		const stillWriting = (this.writing.get(key) ?? 1) - 1;
		if (stillWriting > 0) {
			this.writing.set(key, stillWriting);
			return;
		}
		this.writing.delete(key);
		for (const resolve of this.waiting.get(key) ?? []) resolve();
		this.waiting.delete(key);
	}
}

export const ownReads = new OwnReads();

function keyOf(context: ReadContext): string {
	return `${context.conversationID} ${context.threadRootID ?? ''}`;
}

function isSameCount(left: MessengerReadCount | undefined, right: MessengerReadCount | undefined): boolean {
	if (!left || !right) return left === right;
	if (left.status === 'unknown' || right.status === 'unknown') return left.status === right.status;
	return left.status === right.status && left.value === right.value;
}
