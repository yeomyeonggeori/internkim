import type { Event } from 'nostr-tools/pure';
import type { CompanyEvent } from '$lib/company-event';

const reactionKind = 7;
const eventDeletionKind = 5;
const messageDeletionKind = 9005;
const messageEditKind = 40003;
const messageChangedKind = 'message.changed';

export const messageChangeKinds = [reactionKind, eventDeletionKind, messageDeletionKind, messageEditKind];

export function messageChangeOf(event: Event): CompanyEvent | null {
	if (!messageChangeKinds.includes(event.kind)) return null;
	const conversationID = event.tags.find((tag) => tag[0] === 'h')?.[1];
	return conversationID ? { kind: messageChangedKind, conversationID } : null;
}

export function isMessageChange(event: CompanyEvent): boolean {
	return event.kind === messageChangedKind;
}
