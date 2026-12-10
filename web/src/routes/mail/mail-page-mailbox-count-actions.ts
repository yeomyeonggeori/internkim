import { fetchMailboxes } from './mail-api';
import { normalizeMailMessagePageCacheActorEmail } from './mail-message-page-cache';
import type { MailPageControllerState, MailPageText } from './mail-page-controller-types';
import type { Mailbox } from './mail-types';

export type MailboxCountChanges = {
	inFlight: number;
	generation: number;
};

const inFlightMailboxLists = new Map<string, Promise<Mailbox[]>>();

export function createMailboxCountChanges(): MailboxCountChanges {
	return { inFlight: 0, generation: 0 };
}

export function resetInFlightMailboxLists(): void {
	inFlightMailboxLists.clear();
}

export function fetchMailboxesDeduped(
	actorEmail: string,
	errors: { fallback: string; serviceUnavailable: string },
	generation = 0
): Promise<Mailbox[]> {
	const key = `${normalizeMailMessagePageCacheActorEmail(actorEmail)}\u0000${generation}`;
	const existing = inFlightMailboxLists.get(key);
	if (existing) return existing;
	const request = fetchMailboxes(errors).finally(() => {
		if (inFlightMailboxLists.get(key) === request) inFlightMailboxLists.delete(key);
	});
	inFlightMailboxLists.set(key, request);
	return request;
}

export async function loadPageMailboxes(controller: MailPageControllerState, text: MailPageText) {
	const actorEmail = controller.mailActorEmail();
	const generation = controller.mailboxCountChanges.generation;
	controller.isLoadingMailboxes = true;
	try {
		const mailboxes = await fetchMailboxesDeduped(actorEmail, controller.mailErrors(text.errors.loadMailboxes), generation);
		if (!canTakeServerMailboxCounts(controller, actorEmail, generation)) return;
		controller.mailboxes = mailboxes;
		controller.onCacheUpdated?.();
	} finally {
		controller.isLoadingMailboxes = false;
	}
}

export async function changeMailboxCounts<Result>(
	controller: MailPageControllerState,
	text: MailPageText,
	change: () => Promise<Result>
): Promise<Result> {
	const changes = controller.mailboxCountChanges;
	changes.inFlight += 1;
	changes.generation += 1;
	try {
		return await change();
	} finally {
		changes.inFlight -= 1;
		changes.generation += 1;
		if (changes.inFlight === 0) void recountMailboxes(controller, text);
	}
}

function recountMailboxes(controller: MailPageControllerState, text: MailPageText) {
	return loadPageMailboxes(controller, text).catch((failure) => {
		console.warn('mail did not recount its mailboxes', failure);
	});
}

function canTakeServerMailboxCounts(controller: MailPageControllerState, actorEmail: string, generation: number) {
	if (normalizeMailMessagePageCacheActorEmail(controller.mailActorEmail()) !== normalizeMailMessagePageCacheActorEmail(actorEmail)) return false;
	if (controller.mailboxes.length === 0) return true;
	const changes = controller.mailboxCountChanges;
	return changes.inFlight === 0 && changes.generation === generation;
}
