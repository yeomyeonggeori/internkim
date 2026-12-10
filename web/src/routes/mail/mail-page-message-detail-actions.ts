import { fetchMailMessage } from './mail-api';
import { mailPageMessageKey, mergeMessageDetailEnvelope, selectedVisibleMessage } from './mail-message-detail-cache';
import { normalizeMailMessagePageCacheActorEmail } from './mail-message-page-cache';
import type { MailPageControllerState, MailPageText } from './mail-page-controller-types';
import type { MailMessage } from './mail-types';
import { markMailMessageRead } from './mail-page-message-mutation-actions';
import { discardDeniedMail, isMailAccessDenied } from './mail-read-error';

const inFlightDetailPrefetches = new Map<string, Promise<MailMessage | null>>();

function detailFlightKey(actorEmail: string, messageKey: string): string {
	return `${normalizeMailMessagePageCacheActorEmail(actorEmail)}\0${messageKey}`;
}

export function resetInFlightMailDetailRequests(): void {
	inFlightDetailPrefetches.clear();
}

export function prefetchMessageDetail(controller: MailPageControllerState, text: MailPageText, message: MailMessage): void {
	const actorEmail = controller.mailActorEmail();
	const messageKey = mailPageMessageKey(message);
	if (!messageKey || controller.messageDetailCache.has(messageKey)) return;
	const flightKey = detailFlightKey(actorEmail, messageKey);
	if (inFlightDetailPrefetches.has(flightKey)) return;
	const normalizedActor = normalizeMailMessagePageCacheActorEmail(actorEmail);
	const request = fetchMailMessage(message, controller.mailErrors(text.errors.loadMessage))
		.then((detail) => {
			if (normalizeMailMessagePageCacheActorEmail(controller.mailActorEmail()) !== normalizedActor) return null;
			const merged: MailMessage = { ...message, ...detail };
			controller.messageDetailCache.set(messageKey, merged);
			controller.onCacheUpdated?.();
			return merged;
		})
		.catch(() => null)
		.finally(() => {
			if (inFlightDetailPrefetches.get(flightKey) === request) inFlightDetailPrefetches.delete(flightKey);
		});
	inFlightDetailPrefetches.set(flightKey, request);
}

export function selectMailPageMessage(controller: MailPageControllerState, text: MailPageText, message: MailMessage) {
	controller.selectedMessage = message;
	void loadMessageDetail(controller, text, message);
	void markMailMessageRead(controller, text, message);
}

export function showVisibleMessage(controller: MailPageControllerState, text: MailPageText, canSelectFirstMessage = controller.canSelectFirstMessage) {
	const message = selectedVisibleMessage(controller.visibleMessages(), controller.selectedMessage, canSelectFirstMessage);
	controller.selectedMessage = message;
	if (message) selectMailPageMessage(controller, text, message);
}

export async function loadMessageDetail(controller: MailPageControllerState, text: MailPageText, message: MailMessage) {
	const requestID = nextMessageDetailRequestID(controller);
	const actorEmail = controller.mailActorEmail();
	const messageKey = mailPageMessageKey(message);
	const cachedMessage = controller.messageDetailCache.get(messageKey);
	if (cachedMessage) {
		const currentMessage = controller.messages.find((candidateMessage) => mailPageMessageKey(candidateMessage) === messageKey) ?? message;
		const mergedMessage = mergeMessageDetailEnvelope(cachedMessage, currentMessage);
		controller.messageDetailCache.set(messageKey, mergedMessage);
		controller.selectedMessage = mergedMessage;
		controller.isLoadingMessage = false;
		controller.errorMessage = '';
		return;
	}
	controller.isLoadingMessage = true;
	controller.errorMessage = '';
	try {
		const inFlight = inFlightDetailPrefetches.get(detailFlightKey(actorEmail, messageKey));
		const prefetched = inFlight ? await inFlight : null;
		if (prefetched) {
			if (!isCurrentMessageDetailRequest(controller, requestID, actorEmail, messageKey)) return;
			const currentMessage = controller.messages.find((candidateMessage) => mailPageMessageKey(candidateMessage) === messageKey) ?? message;
			const mergedMessage = mergeMessageDetailEnvelope(prefetched, currentMessage);
			controller.messageDetailCache.set(messageKey, mergedMessage);
			controller.selectedMessage = mergedMessage;
			return;
		}
		const detail = await fetchMailMessage(message, controller.mailErrors(text.errors.loadMessage));
		if (!isCurrentMessageDetailRequest(controller, requestID, actorEmail, messageKey)) return;
		const currentMessage = controller.messages.find((candidateMessage) => mailPageMessageKey(candidateMessage) === messageKey) ?? message;
		controller.selectedMessage = mergeMessageDetailEnvelope({ ...message, ...detail }, currentMessage);
		controller.messageDetailCache.set(messageKey, controller.selectedMessage);
		controller.onCacheUpdated?.();
	} catch (error) {
		if (!isCurrentMessageDetailRequest(controller, requestID, actorEmail, messageKey)) return;
		if (isMailAccessDenied(error)) discardDeniedMail(controller);
		controller.errorMessage = error instanceof Error ? error.message : text.errors.loadMessage;
	} finally {
		if (isCurrentMessageDetailRequest(controller, requestID, actorEmail, messageKey)) controller.isLoadingMessage = false;
	}
}

function nextMessageDetailRequestID(controller: MailPageControllerState) {
	controller.messageDetailRequestID += 1;
	return controller.messageDetailRequestID;
}

function isCurrentMessageDetailRequest(controller: MailPageControllerState, requestID: number, actorEmail: string, messageKey: string) {
	return (
		controller.messageDetailRequestID === requestID &&
		normalizeMailMessagePageCacheActorEmail(controller.mailActorEmail()) === normalizeMailMessagePageCacheActorEmail(actorEmail) &&
		mailPageMessageKey(controller.selectedMessage) === messageKey
	);
}
