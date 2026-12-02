import type { Event } from 'nostr-tools/pure';
import type { CompanyEvent } from '$lib/company-event';

const channelChangedKind = 'channel.changed';
const editMetadataKind = 9002;
const memberAddedKind = 44100;
const memberRemovedKind = 44101;

export const channelEditKinds = [editMetadataKind];
export const membershipKinds = [memberAddedKind, memberRemovedKind];

const changeKinds = new Set([...channelEditKinds, ...membershipKinds]);

export function channelChangeOf(event: Event): CompanyEvent | null {
	if (!changeKinds.has(event.kind)) return null;
	const conversationID = event.tags.find((tag) => tag[0] === 'h')?.[1];
	if (!conversationID) return null;
	return { kind: channelChangedKind, conversationID };
}

export function isChannelChange(event: CompanyEvent): boolean {
	return event.kind === channelChangedKind;
}
