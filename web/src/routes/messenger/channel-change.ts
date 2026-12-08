import type { ChannelRole } from '$lib/components/channel/channel-api';
import { MessengerRefusal } from '$lib/messenger/messenger-api';

export function canChangeChannel(role: ChannelRole | undefined, isKeptByCircle: boolean): boolean {
	return (role === 'owner' || role === 'admin') && !isKeptByCircle;
}

export function channelChangeRefusalText(failure: unknown, notManagerText: string, fallback: string): string {
	if (failure instanceof MessengerRefusal && failure.reason === 'not-owner-or-admin') return notManagerText;
	return failure instanceof Error ? failure.message : fallback;
}
