import type { NotificationCategory } from './categories.ts';
import type { ReplyTarget } from './push-vocabulary.ts';

export type ReplyTargetAsked = {
	category: NotificationCategory;
	conversationID: string;
	conversationKind: unknown;
	senderID: string;
	senderIsTheAgent: boolean;
};

export function replyTargetOf(asked: ReplyTargetAsked): ReplyTarget | undefined {
	if (asked.category !== 'message' || asked.conversationID === '') return undefined;
	if (asked.conversationKind === 'group') {
		return { conversationID: asked.conversationID, kind: 'group', senderID: asked.senderID };
	}
	if (asked.conversationKind === 'dm' && asked.senderIsTheAgent) {
		return { conversationID: asked.conversationID, kind: 'agent', senderID: '' };
	}
	if (asked.conversationKind === 'dm' && asked.senderID !== '') {
		return { conversationID: asked.conversationID, kind: 'dm', senderID: asked.senderID };
	}
	return undefined;
}
