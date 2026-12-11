import type { Filter } from 'nostr-tools/filter';
import { channelEditKinds, membershipKinds } from './channel-change';
import { messageChangeKinds } from './message-change';

const streamMessageKind = 9;

export function buzzArrivalFilters(memberPublicKey: string, channelIDs: string[], since: number): Filter[] {
	const addressedToMember: Filter = { kinds: membershipKinds, '#p': [memberPublicKey], since };
	if (channelIDs.length === 0) return [addressedToMember];
	return [{ kinds: [streamMessageKind, ...channelEditKinds, ...messageChangeKinds], '#h': channelIDs, since }, addressedToMember];
}
