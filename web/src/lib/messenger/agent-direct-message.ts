import type { ChannelSummary } from '$lib/components/channel/channel-api';

export function isAgentDirectMessage(conversation: ChannelSummary): boolean {
	return conversation.kind === 'dm' && conversation.isWithTheAgent === true;
}

export function leftOutOfMessenger(conversations: readonly ChannelSummary[], mutedIDs: ReadonlySet<string>): ReadonlySet<string> {
	const agentDirectMessageIDs = conversations.filter(isAgentDirectMessage).map((conversation) => conversation.id);
	if (agentDirectMessageIDs.length === 0) return mutedIDs;
	return new Set([...mutedIDs, ...agentDirectMessageIDs]);
}
