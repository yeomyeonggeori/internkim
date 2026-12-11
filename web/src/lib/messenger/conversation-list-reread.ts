import type { ChannelSummary } from '$lib/components/channel/channel-api';

export function withConversationsReread(
	current: readonly ChannelSummary[],
	askedIDs: readonly string[],
	answered: readonly ChannelSummary[]
): ChannelSummary[] {
	const asked = new Set(askedIDs);
	const rereadOf = new Map(answered.filter((conversation) => asked.has(conversation.id)).map((conversation) => [conversation.id, conversation]));
	const known = new Set(current.map((conversation) => conversation.id));
	const kept = current.flatMap((conversation) => {
		if (!asked.has(conversation.id)) return [conversation];
		const reread = rereadOf.get(conversation.id);
		return reread ? [reread] : [];
	});
	const joined = [...rereadOf.values()].filter((conversation) => !known.has(conversation.id));
	return [...kept, ...joined];
}
