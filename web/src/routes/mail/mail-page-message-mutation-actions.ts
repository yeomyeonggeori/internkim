import { moveMailMessage, updateMailMessageFlags } from './mail-api';
import { mailPageMessageKey } from './mail-message-detail-cache';
import { normalizeMailMessagePageCacheActorEmail, removeMessageFromPageCache, updateMessageInPageCache } from './mail-message-page-cache';
import { MAIL_MOVE_TARGET_HINTS, mailboxNameByHint } from './mail-page-utils';
import type { MailMoveTarget } from './mail-page-utils';
import type { MailPageControllerState, MailPageText } from './mail-page-controller-types';
import type { Mailbox, MailMessage } from './mail-types';
import { loadMessageDetail } from './mail-page-message-detail-actions';
import { changeMailboxCounts } from './mail-page-mailbox-count-actions';
import { mailReadInView, shownMessageListScope } from './mail-read-in-view';

type PendingReadState = { isRead: boolean; token: number };
const pendingReadStates = new Map<string, PendingReadState>();
let pendingReadSequence = 0;

function pendingReadKey(actorEmail: string, messageKey: string): string {
	return `${normalizeMailMessagePageCacheActorEmail(actorEmail)}\0${messageKey}`;
}

export function applyPendingReadStates(actorEmail: string, messages: MailMessage[]): MailMessage[] {
	if (pendingReadStates.size === 0) return messages;
	return messages.map((message) => {
		const pending = pendingReadStates.get(pendingReadKey(actorEmail, mailPageMessageKey(message)));
		if (!pending || message.isRead === pending.isRead) return message;
		return { ...message, isRead: pending.isRead };
	});
}

export function resetPendingReadStates(): void {
	pendingReadStates.clear();
}

function adjustMailboxCounts(mailboxes: Mailbox[], mailboxName: string, totalDelta: number, unseenDelta: number): Mailbox[] {
	return mailboxes.map((mailbox) => {
		if (mailbox.name !== mailboxName) return mailbox;
		return {
			...mailbox,
			total: Math.max(0, mailbox.total + totalDelta),
			unseen: Math.max(0, mailbox.unseen + unseenDelta)
		};
	});
}

function insertMessageAt(messages: MailMessage[], message: MailMessage, messageKey: string, index: number): MailMessage[] {
	if (messages.some((candidate) => mailPageMessageKey(candidate) === messageKey)) return messages;
	const next = [...messages];
	const clampedIndex = index >= 0 ? Math.min(index, next.length) : 0;
	next.splice(clampedIndex, 0, message);
	return next;
}

function applyMessageReadState(controller: MailPageControllerState, messageKey: string, isRead: boolean): void {
	const cachedMessage = controller.messageDetailCache.get(messageKey);
	if (cachedMessage) controller.messageDetailCache.set(messageKey, { ...cachedMessage, isRead });
	if (mailPageMessageKey(controller.selectedMessage) === messageKey && controller.selectedMessage) {
		controller.selectedMessage = { ...controller.selectedMessage, isRead };
	}
	controller.messages = controller.messages.map((candidateMessage) =>
		mailPageMessageKey(candidateMessage) === messageKey ? { ...candidateMessage, isRead } : candidateMessage
	);
	updateMessageInPageCache(controller.messageListCache, messageKey, (candidateMessage) => ({ ...candidateMessage, isRead }));
}

export async function moveSelectedMailMessage(controller: MailPageControllerState, text: MailPageText, target: MailMoveTarget) {
	if (!controller.selectedMessage) return;
	await changeMailboxCounts(controller, text, () => moveMessageOptimistically(controller, text, target));
}

async function moveMessageOptimistically(controller: MailPageControllerState, text: MailPageText, target: MailMoveTarget) {
	if (!controller.selectedMessage) return;
	const movedMessage = controller.selectedMessage;
	const movedMessageKey = mailPageMessageKey(movedMessage);
	const targetMailbox = mailboxNameByHint(controller.pageMailboxes(), MAIL_MOVE_TARGET_HINTS[target]);
	if (!targetMailbox) {
		controller.errorMessage = `${target} ${text.errors.mailboxNotFound}`;
		return;
	}

	const startingMailbox = controller.selectedMailbox;
	const previousIndex = controller.messages.findIndex((message) => mailPageMessageKey(message) === movedMessageKey);
	const previousSelectedMessage = controller.selectedMessage;
	const previousCachedDetail = controller.messageDetailCache.get(movedMessageKey);
	const previousReadInView = controller.readInView;
	const removedFromCachePages: Array<{ cacheKey: string; index: number }> = [];
	for (const [cacheKey, entry] of controller.messageListCache.entries()) {
		const index = entry.messages.findIndex((message) => mailPageMessageKey(message) === movedMessageKey);
		if (index >= 0) removedFromCachePages.push({ cacheKey, index });
	}

	controller.errorMessage = '';
	controller.messages = controller.messages.filter((message) => mailPageMessageKey(message) !== movedMessageKey);
	removeMessageFromPageCache(controller.messageListCache, movedMessageKey);
	controller.messageDetailCache.delete(movedMessageKey);
	controller.readInView = mailReadInView.release(controller.readInView, movedMessageKey);
	const unseenDelta = movedMessage.isRead ? 0 : 1;
	controller.mailboxes = adjustMailboxCounts(
		adjustMailboxCounts(controller.mailboxes, movedMessage.mailbox, -1, -unseenDelta),
		targetMailbox,
		1,
		unseenDelta
	);
	let optimisticNextSelected: MailMessage | null = null;
	if (mailPageMessageKey(controller.selectedMessage) === movedMessageKey) {
		optimisticNextSelected = controller.visibleMessages()[0] ?? null;
		controller.selectedMessage = optimisticNextSelected;
		if (optimisticNextSelected) void loadMessageDetail(controller, text, optimisticNextSelected);
	}

	try {
		await moveMailMessage(movedMessage, targetMailbox, controller.mailErrors(text.errors.moveMessage));
	} catch (error) {
		if (controller.selectedMailbox === startingMailbox) {
			controller.messages = insertMessageAt(controller.messages, movedMessage, movedMessageKey, previousIndex);
		}
		for (const { cacheKey, index } of removedFromCachePages) {
			const entry = controller.messageListCache.get(cacheKey);
			if (!entry) continue;
			const restored = insertMessageAt(entry.messages, movedMessage, movedMessageKey, index);
			if (restored !== entry.messages) {
				controller.messageListCache.set(cacheKey, { ...entry, messages: restored });
			}
		}
		controller.mailboxes = adjustMailboxCounts(
			adjustMailboxCounts(controller.mailboxes, movedMessage.mailbox, 1, unseenDelta),
			targetMailbox,
			-1,
			-unseenDelta
		);
		if (previousCachedDetail) controller.messageDetailCache.set(movedMessageKey, previousCachedDetail);
		controller.readInView = previousReadInView;
		if (
			controller.selectedMessage === optimisticNextSelected ||
			(optimisticNextSelected !== null &&
				mailPageMessageKey(controller.selectedMessage) === mailPageMessageKey(optimisticNextSelected))
		) {
			controller.selectedMessage = previousSelectedMessage;
		}
		controller.errorMessage = error instanceof Error ? error.message : text.errors.moveMessage;
	}
}

export function markMailMessageRead(controller: MailPageControllerState, text: MailPageText, message: MailMessage) {
	return setMailMessageRead(controller, text, message, true);
}

export async function setMailMessageRead(controller: MailPageControllerState, text: MailPageText, message: MailMessage, isRead: boolean) {
	if (message.isRead === isRead) return;
	const messageKey = mailPageMessageKey(message);
	const key = pendingReadKey(controller.mailActorEmail(), messageKey);
	const token = ++pendingReadSequence;
	const previousIsRead = message.isRead;
	const previousReadInView = controller.readInView;
	const unseenDelta = isRead ? -1 : 1;

	pendingReadStates.set(key, { isRead, token });
	applyMessageReadState(controller, messageKey, isRead);
	controller.readInView = readInViewAfter(controller, { ...message, isRead });
	controller.mailboxes = adjustMailboxCounts(controller.mailboxes, message.mailbox, 0, unseenDelta);
	controller.onCacheUpdated?.();

	await changeMailboxCounts(controller, text, async () => {
		try {
			await updateMailMessageFlags(message, isRead, controller.mailErrors(text.errors.updateMessageFlags));
		} catch (error) {
			applyMessageReadState(controller, messageKey, previousIsRead);
			controller.readInView = previousReadInView;
			controller.mailboxes = adjustMailboxCounts(controller.mailboxes, message.mailbox, 0, -unseenDelta);
			controller.onCacheUpdated?.();
			controller.errorMessage = error instanceof Error ? error.message : text.errors.updateMessageFlags;
		} finally {
			if (pendingReadStates.get(key)?.token === token) {
				pendingReadStates.delete(key);
			}
		}
	});
}

function readInViewAfter(controller: MailPageControllerState, message: MailMessage) {
	if (!message.isRead) return mailReadInView.release(controller.readInView, mailPageMessageKey(message));
	if (!controller.isShowingUnreadOnly) return controller.readInView;
	return mailReadInView.keep(controller.readInView, shownMessageListScope(controller), message);
}
