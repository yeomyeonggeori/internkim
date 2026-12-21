import type { ChannelSummary } from '$lib/components/channel/channel-api';

export function isAgentDirectMessage(conversation: ChannelSummary): boolean {
	return conversation.kind === 'dm' && conversation.isWithTheAgent === true;
}
