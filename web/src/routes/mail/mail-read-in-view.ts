import { mailMessageListScope } from './mail-message-page-cache';
import { mailMessageKey } from './mail-message-utils';
import type { MailPageControllerState } from './mail-page-controller-types';
import type { MailMessage } from './mail-types';

export type MailReadInView = {
	scope: string;
	messages: MailMessage[];
};

export const nothingReadInView: MailReadInView = { scope: '', messages: [] };

export function shownMessageListScope(controller: MailPageControllerState): string {
	return mailMessageListScope(controller.mailActorEmail(), controller.selectedMailbox, {
		searchText: controller.activeSearchText,
		isUnreadOnly: controller.isShowingUnreadOnly
	});
}

export function messagesReadInView(readInView: MailReadInView, scope: string): MailMessage[] {
	return readInView.scope === scope ? readInView.messages : [];
}

export function keepReadInView(readInView: MailReadInView, scope: string, message: MailMessage): MailReadInView {
	const key = mailMessageKey(message);
	const kept = messagesReadInView(readInView, scope).filter((candidate) => mailMessageKey(candidate) !== key);
	return { scope, messages: [...kept, message] };
}

export function releaseFromView(readInView: MailReadInView, messageKey: string): MailReadInView {
	const messages = readInView.messages.filter((candidate) => mailMessageKey(candidate) !== messageKey);
	if (messages.length === readInView.messages.length) return readInView;
	return { scope: readInView.scope, messages };
}

export function visibleMailMessages(controller: MailPageControllerState): MailMessage[] {
	if (!controller.isShowingUnreadOnly) return controller.messages;
	const keptKeys = new Set(messagesReadInView(controller.readInView, shownMessageListScope(controller)).map(mailMessageKey));
	return controller.messages.filter((message) => !message.isRead || keptKeys.has(mailMessageKey(message)));
}

export function withMessagesReadInView(messages: MailMessage[], keptMessages: MailMessage[]): MailMessage[] {
	return keptMessages.reduce(insertByNewestUID, messages);
}

function insertByNewestUID(messages: MailMessage[], message: MailMessage): MailMessage[] {
	const key = mailMessageKey(message);
	if (messages.some((candidate) => mailMessageKey(candidate) === key)) return messages;
	const olderIndex = messages.findIndex((candidate) => candidate.uid < message.uid);
	if (olderIndex < 0) return [...messages, message];
	return [...messages.slice(0, olderIndex), message, ...messages.slice(olderIndex)];
}
