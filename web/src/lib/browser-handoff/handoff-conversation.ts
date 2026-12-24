import { companyPathOf } from '$lib/company-path';
import { conversationPathOf } from '$lib/menu-bar/menu-bar-paths';
import { bareIDOf } from '$lib/messenger/agent-work';

export type HandoffConversation = { conversationID: string; threadID: string; isDirect: boolean };

export function readHandoffConversation(offered: unknown): HandoffConversation | null {
	if (typeof offered !== 'object' || offered === null) return null;
	const { conversationID, threadID, isDirect }: { conversationID?: unknown; threadID?: unknown; isDirect?: unknown } = offered;
	if (typeof conversationID !== 'string' || typeof threadID !== 'string') return null;
	return { conversationID, threadID, isDirect: isDirect === true };
}

export function handoffConversationPathOf(slug: string, { conversationID, threadID, isDirect }: HandoffConversation): string {
	const rootMessageID = threadID === conversationID ? null : bareIDOf(threadID);
	if (!isDirect) return conversationPathOf(slug, conversationID, rootMessageID);
	const agentPage = companyPathOf(slug, '/assistant');
	return rootMessageID ? `${agentPage}?session=${encodeURIComponent(rootMessageID)}` : agentPage;
}
