import type { ChannelSummary } from '$lib/components/channel/channel-api';

export type BlockablePartner = { memberID: string; name: string };

export function blockablePartnerOf(conversation: ChannelSummary | undefined): BlockablePartner | undefined {
	if (conversation?.kind !== 'dm' || conversation.counterpart?.isAgent === true) return undefined;
	const memberID = conversation.counterpart?.memberID;
	return memberID ? { memberID, name: conversation.name } : undefined;
}

function isWithABlockedPartner(conversation: ChannelSummary, blockedMemberIDs: ReadonlySet<string>): boolean {
	const partner = blockablePartnerOf(conversation);
	return partner !== undefined && blockedMemberIDs.has(partner.memberID);
}

export function withoutBlockedPartners(
	conversations: ChannelSummary[],
	blockedMemberIDs: ReadonlySet<string>
): ChannelSummary[] {
	return conversations.filter((conversation) => !isWithABlockedPartner(conversation, blockedMemberIDs));
}

export function blockedConversationIDsOf(
	conversations: ChannelSummary[],
	blockedMemberIDs: ReadonlySet<string>
): ReadonlySet<string> {
	const blocked = conversations.filter((conversation) => isWithABlockedPartner(conversation, blockedMemberIDs));
	return new Set(blocked.map((conversation) => conversation.id));
}

export function withoutBlockedConversations<Entry extends { conversationID: string }>(
	entries: readonly Entry[],
	blockedConversationIDs: ReadonlySet<string>
): Entry[] {
	return entries.filter((entry) => !blockedConversationIDs.has(entry.conversationID));
}

export function withoutBlockedDirectMessages<Entry extends { conversationID: string }>(
	conversations: ChannelSummary[],
	inboxEntries: readonly Entry[],
	blockedMemberIDs: ReadonlySet<string>
): { conversations: ChannelSummary[]; inboxEntries: Entry[] } {
	const blockedConversationIDs = blockedConversationIDsOf(conversations, blockedMemberIDs);
	return {
		conversations: withoutBlockedPartners(conversations, blockedMemberIDs),
		inboxEntries: withoutBlockedConversations(inboxEntries, blockedConversationIDs)
	};
}
