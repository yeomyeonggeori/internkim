import { userFacingFailure } from '$lib/user-facing-failure';
import { fetchMailMessage } from './mail-api';
import { mailPageMessageKey, mergeMessageDetailEnvelope, selectedVisibleMessage } from './mail-message-detail-cache';
import { normalizeMailMessagePageCacheActorEmail } from './mail-message-page-cache';
import type { MailPageControllerState, MailPageText } from './mail-page-controller-types';
import type { MailMessage } from './mail-types';
import { markMailMessageRead } from './mail-page-message-mutation-actions';
import { discardDeniedMail, isMailAccessDenied } from './mail-read-error';

type MailMessageDetail = Awaited<ReturnType<typeof fetchMailMessage>>;

const inFlightDetailRequests = new Map<string, Promise<MailMessageDetail>>();

function detailFlightKey(actorEmail: string, messageKey: string): string {
	return `${normalizeMailMessagePageCacheActorEmail(actorEmail)}\0${messageKey}`;
}

export function resetInFlightMailDetailRequests(): void {
	inFlightDetailRequests.clear();
}

function fetchMessageDetailDeduped(controller: MailPageControllerState, text: MailPageText, message: MailMessage): Promise<MailMessageDetail> {
	const flightKey = detailFlightKey(controller.mailActorEmail(), mailPageMessageKey(message));
	const existing = inFlightDetailRequests.get(flightKey);
	if (existing) return existing;
	const request = fetchMailMessage(message, controller.mailErrors(text.errors.loadMessage));
	const forgetRequest = () => {
		if (inFlightDetailRequests.get(flightKey) === request) inFlightDetailRequests.delete(flightKey);
	};
	void request.then(forgetRequest, forgetRequest);
	inFlightDetailRequests.set(flightKey, request);
	return request;
}

export function prefetchMessageDetail(controller: MailPageControllerState, text: MailPageText, message: MailMessage): void {
	const actorEmail = controller.mailActorEmail();
	const messageKey = mailPageMessageKey(message);
	if (!messageKey || controller.messageDetailCache.has(messageKey)) return;
	fetchMessageDetailDeduped(controller, text, message)
		.then((detail) => {
			if (!isSameMailActor(controller, actorEmail) || controller.messageDetailCache.has(messageKey)) return;
			controller.messageDetailCache.set(messageKey, { ...message, ...detail });
			controller.onCacheUpdated?.();
		})
		.catch(() => {});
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
		showMessageDetail(controller, messageKey, message, cachedMessage);
		controller.isLoadingMessage = false;
		controller.errorMessage = '';
		return;
	}
	controller.isLoadingMessage = true;
	controller.errorMessage = '';
	try {
		const detail = await fetchMessageDetailDeduped(controller, text, message);
		if (!isCurrentMessageDetailRequest(controller, requestID, actorEmail, messageKey)) return;
		showMessageDetail(controller, messageKey, message, { ...message, ...detail });
		controller.onCacheUpdated?.();
	} catch (error) {
		if (!isCurrentMessageDetailRequest(controller, requestID, actorEmail, messageKey)) return;
		if (isMailAccessDenied(error)) discardDeniedMail(controller);
		controller.errorMessage = userFacingFailure('Loading the mail message failed', error, { failed: text.errors.loadMessage });
	} finally {
		if (isCurrentMessageDetailRequest(controller, requestID, actorEmail, messageKey)) controller.isLoadingMessage = false;
	}
}

function showMessageDetail(controller: MailPageControllerState, messageKey: string, message: MailMessage, detail: MailMessage) {
	const currentMessage = controller.messages.find((candidateMessage) => mailPageMessageKey(candidateMessage) === messageKey) ?? message;
	const mergedMessage = mergeMessageDetailEnvelope(detail, currentMessage);
	controller.messageDetailCache.set(messageKey, mergedMessage);
	controller.selectedMessage = mergedMessage;
}

function nextMessageDetailRequestID(controller: MailPageControllerState) {
	controller.messageDetailRequestID += 1;
	return controller.messageDetailRequestID;
}

function isCurrentMessageDetailRequest(controller: MailPageControllerState, requestID: number, actorEmail: string, messageKey: string) {
	return (
		controller.messageDetailRequestID === requestID &&
		isSameMailActor(controller, actorEmail) &&
		mailPageMessageKey(controller.selectedMessage) === messageKey
	);
}

function isSameMailActor(controller: MailPageControllerState, actorEmail: string) {
	return normalizeMailMessagePageCacheActorEmail(controller.mailActorEmail()) === normalizeMailMessagePageCacheActorEmail(actorEmail);
}
