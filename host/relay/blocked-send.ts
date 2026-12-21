import type { Answered } from './held-asks';
import type { ActorCredential } from './forward';
import { reasonOf } from './failure';
import { blockedReason } from './blocked-reason';

const conversationsListCapability = 'person.conversations.list';
const defaultMaxKnownConversations = 1024;

export type BlockedSendChecking = {
	counterpartsOf: (memberID: string) => Promise<Set<string>>;
	askChatd: (capability: string, body: Record<string, unknown>) => Promise<Answered>;
	memberIDsOf: (externalIDs: string[]) => Promise<Map<string, string>>;
	maxKnownConversations?: number;
};

export type BlockedSendRefusal = (
	memberID: string,
	conversationID: string,
	actor: ActorCredential
) => Promise<Answered | undefined>;

type ListedConversation = { kind: string; participantExternalIDs: string[]; isWithTheAgent: boolean };

type KnownConversation = { isBetweenTwoPeople: true; participantExternalIDs: string[] } | { isBetweenTwoPeople: false };

class KnownConversations {
	private readonly known = new Map<string, KnownConversation>();

	constructor(private readonly maxEntries: number) {}

	get(conversationID: string): KnownConversation | undefined {
		return this.known.get(conversationID);
	}

	remember(conversationID: string, conversation: KnownConversation): void {
		this.known.delete(conversationID);
		this.known.set(conversationID, conversation);
		while (this.known.size > this.maxEntries) {
			const oldest = this.known.keys().next();
			if (oldest.done) return;
			this.known.delete(oldest.value);
		}
	}
}

export function blockedSendRefuser(checking: BlockedSendChecking): BlockedSendRefusal {
	const known = new KnownConversations(Math.max(1, checking.maxKnownConversations ?? defaultMaxKnownConversations));
	return (memberID, conversationID, actor) =>
		refusalOfBlockedSend(checking, known, memberID, conversationID, actor).catch((failure) => {
			console.error('a write to a conversation went through without a block check', {
				memberID,
				conversationID,
				reason: reasonOf(failure)
			});
			return undefined;
		});
}

async function refusalOfBlockedSend(
	checking: BlockedSendChecking,
	known: KnownConversations,
	memberID: string,
	conversationID: string,
	actor: ActorCredential
): Promise<Answered | undefined> {
	const counterparts = await checking.counterpartsOf(memberID);
	if (counterparts.size === 0) return undefined;

	const conversation = await knownConversation(checking, known, conversationID, actor);
	if (!conversation?.isBetweenTwoPeople) return undefined;

	const memberIDs = await checking.memberIDsOf(conversation.participantExternalIDs);
	const blocksSomeone = [...memberIDs.values()].some(
		(participantID) => participantID !== memberID && counterparts.has(participantID)
	);
	if (!blocksSomeone) return undefined;
	return { status: 403, body: { error: 'this conversation does not take messages', reason: blockedReason } };
}

async function knownConversation(
	checking: BlockedSendChecking,
	known: KnownConversations,
	conversationID: string,
	actor: ActorCredential
): Promise<KnownConversation | undefined> {
	const held = known.get(conversationID);
	if (held) return held;

	const listed = await checking.askChatd(conversationsListCapability, { actor, conversationIDs: [conversationID] });
	if (listed.status >= 300) throw new Error(`the messenger answered ${listed.status} listing conversation ${conversationID}`);
	const conversation = listedConversationsOf(listed.body)[0];
	if (!conversation) return undefined;

	const kept = knownConversationOf(conversation);
	known.remember(conversationID, kept);
	return kept;
}

const peopleInADirectConversation = 2;

function knownConversationOf(conversation: ListedConversation): KnownConversation {
	if (conversation.kind !== 'dm' || conversation.isWithTheAgent) return { isBetweenTwoPeople: false };
	if (conversation.participantExternalIDs.length !== peopleInADirectConversation) return { isBetweenTwoPeople: false };
	return { isBetweenTwoPeople: true, participantExternalIDs: conversation.participantExternalIDs };
}

function listedConversationsOf(answer: unknown): ListedConversation[] {
	if (typeof answer !== 'object' || answer === null || !('conversations' in answer)) return [];
	const conversations = answer.conversations;
	if (!Array.isArray(conversations)) return [];
	return conversations.flatMap((conversation: unknown) => {
		const listed = listedConversationOf(conversation);
		return listed ? [listed] : [];
	});
}

function listedConversationOf(conversation: unknown): ListedConversation | null {
	if (typeof conversation !== 'object' || conversation === null) return null;
	if (!('kind' in conversation) || typeof conversation.kind !== 'string') return null;
	const participants = 'participantExternalIDs' in conversation ? conversation.participantExternalIDs : [];
	const isWithTheAgent = 'isWithTheAgent' in conversation && conversation.isWithTheAgent === true;
	return {
		kind: conversation.kind,
		participantExternalIDs: Array.isArray(participants)
			? participants.filter((externalID): externalID is string => typeof externalID === 'string' && externalID !== '')
			: [],
		isWithTheAgent
	};
}
