import { readInViewKeyedBy } from '$lib/read-in-view';
import { mailMessageListScope } from './mail-message-page-cache';
import { mailMessageKey } from './mail-message-utils';
import type { MailPageControllerState } from './mail-page-controller-types';
import type { MailMessage } from './mail-types';

export const mailReadInView = readInViewKeyedBy(mailMessageKey);

export function shownMessageListScope(controller: MailPageControllerState): string {
	return mailMessageListScope(controller.mailActorEmail(), controller.selectedMailbox, {
		searchText: controller.activeSearchText,
		isUnreadOnly: controller.isShowingUnreadOnly
	});
}

export function visibleMailMessages(controller: MailPageControllerState): MailMessage[] {
	if (!controller.isShowingUnreadOnly) return controller.messages;
	return mailReadInView.shownIn(controller.readInView, shownMessageListScope(controller), controller.messages, (message) => !message.isRead);
}

export function withMessagesReadInView(messages: MailMessage[], keptMessages: readonly MailMessage[]): MailMessage[] {
	return keptMessages.reduce(insertByNewestUID, messages);
}

function insertByNewestUID(messages: MailMessage[], message: MailMessage): MailMessage[] {
	const key = mailMessageKey(message);
	if (messages.some((candidate) => mailMessageKey(candidate) === key)) return messages;
	const olderIndex = messages.findIndex((candidate) => candidate.uid < message.uid);
	if (olderIndex < 0) return [...messages, message];
	return [...messages.slice(0, olderIndex), message, ...messages.slice(olderIndex)];
}
