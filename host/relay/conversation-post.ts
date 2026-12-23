import type { Addressing, DeleteInConversation, EditInConversation, PostFileToConversation, PostToConversation } from './acp-session';
import { directConversationType } from './direct-conversation';
import type { KeptAttachment, WorkspaceFile } from './file-transfer';

export type ChatdAnswer = { status: number; body: unknown };

export type ConversationPostSettings = {
	askChatd: (capability: string, body: Record<string, unknown>) => Promise<ChatdAnswer>;
	tellBrowsers: (conversationID: string, messageID: string) => void;
	isWithdrawn?: (conversationID: string, messageID: string) => boolean;
};

export type AgentFilePostSettings = {
	keepForTheMessenger: (requesterEmail: string, file: WorkspaceFile) => Promise<KeptAttachment>;
	postToConversation: PostToConversation;
};

export function conversationPoster(settings: ConversationPostSettings): PostToConversation {
	return async (addressing, { message, attachments = [], facts = {} }) => {
		const threadID = replyThreadOf(addressing);
		if (addressing.conversationType === directConversationType && settings.isWithdrawn?.(addressing.conversationID, threadID)) {
			throw new Error(`the question ${threadID} was deleted, so nothing is posted under it`);
		}
		const posted = await settings.askChatd('reply.send', {
			...facts,
			replyTargetID: threadID,
			message,
			...(attachments.length > 0 ? { attachments } : {})
		});
		if (posted.status >= 300) {
			throw new Error(
				`chatd refused the post to ${threadID} in ${addressing.conversationID} with ${posted.status}: ${JSON.stringify(posted.body)}`
			);
		}
		const messageID = postedMessageIDOf(posted.body);
		settings.tellBrowsers(addressing.conversationID, messageID);
		return messageID;
	};
}

export function conversationEditor(settings: Pick<ConversationPostSettings, 'askChatd'>): EditInConversation {
	return async (addressing, messageID, message) => {
		const threadID = replyThreadOf(addressing);
		const edited = await settings.askChatd('message.edit', { replyTargetID: threadID, messageID, message });
		if (edited.status >= 300) {
			throw new Error(
				`chatd refused the edit of ${messageID} in ${threadID} with ${edited.status}: ${JSON.stringify(edited.body)}`
			);
		}
	};
}

export function conversationDeleter(settings: Pick<ConversationPostSettings, 'askChatd'>): DeleteInConversation {
	return async (addressing, messageID) => {
		const threadID = replyThreadOf(addressing);
		const deleted = await settings.askChatd('message_delete', { replyTargetID: threadID, messageID });
		if (deleted.status >= 300) {
			throw new Error(
				`chatd refused the deletion of ${messageID} in ${threadID} with ${deleted.status}: ${JSON.stringify(deleted.body)}`
			);
		}
	};
}

export function agentFilePoster(settings: AgentFilePostSettings): PostFileToConversation {
	return async (addressing, requesterEmail, file, facts) => {
		const kept = await settings.keepForTheMessenger(requesterEmail, file);
		return settings.postToConversation(addressing, { message: '', attachments: [kept], facts });
	};
}

export function replyThreadOf(addressing: Addressing): string {
	return addressing.replyTargetID ?? addressing.conversationID;
}

function postedMessageIDOf(body: unknown): string {
	if (typeof body !== 'object' || body === null || !('dispatchID' in body)) return '';
	return typeof body.dispatchID === 'string' ? body.dispatchID : '';
}
