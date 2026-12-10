export const replyKinds = ['dm', 'group', 'agent'] as const;

export type ReplyKind = (typeof replyKinds)[number];

export type ReplyTarget = {
	conversationID: string;
	kind: ReplyKind;
	senderID: string;
};

export type Notification = {
	title: string;
	body: string;
	openPath: string;
	tag: string;
	icon?: string;
	senderName?: string;
	senderID?: string;
	messageID?: string;
	withdrawnMessageIDs?: string[];
	imageURL?: string;
	reply?: ReplyTarget;
};

export type NotificationSender = {
	id: string;
	name: string;
	pictureURL: string;
};

export function senderOf(notification: Notification): NotificationSender | null {
	const pictureURL = notification.icon?.startsWith('https://') ? notification.icon : '';
	if (!pictureURL) return null;
	return {
		id: notification.senderID?.trim() ?? '',
		name: notification.senderName?.trim() || notification.title,
		pictureURL
	};
}

export function secureImageURLOf(notification: Notification): string {
	return notification.imageURL?.startsWith('https://') ? notification.imageURL : '';
}

export const messageReplyCategory = 'message-reply';
export const replyConversationIDKey = 'replyConversationID';
export const replyKindKey = 'replyKind';
export const replySenderIDKey = 'replySenderID';

export function replyFieldsOf(reply: ReplyTarget): Record<string, string> {
	return {
		[replyConversationIDKey]: reply.conversationID,
		[replyKindKey]: reply.kind,
		...(reply.senderID ? { [replySenderIDKey]: reply.senderID } : {})
	};
}

export type PushOutcome = 'delivered' | 'gone' | 'refused';

export const readTagKey = 'readTag';
