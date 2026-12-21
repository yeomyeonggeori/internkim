import { OwnChanges, type Change } from '$lib/own-changes';
import { normalizeMailMessagePageCacheActorEmail } from './mail-message-page-cache';
import { mailMessageKey } from './mail-message-utils';
import type { MailMessage } from './mail-types';

const changesByActor = new Map<string, OwnChanges<MailMessage>>();

export function mailMessageChangesOf(actorEmail: string): OwnChanges<MailMessage> {
	const actor = normalizeMailMessagePageCacheActorEmail(actorEmail);
	const known = changesByActor.get(actor);
	if (known) return known;
	const changes = new OwnChanges<MailMessage>(mailMessageKey);
	changesByActor.set(actor, changes);
	return changes;
}

export function forgetMailMessageChanges(): void {
	changesByActor.clear();
}

export function messageRead(isRead: boolean): Change<MailMessage> {
	return (message) => (message.isRead === isRead ? message : { ...message, isRead });
}

export const messageMovedAway: Change<MailMessage> = () => undefined;
