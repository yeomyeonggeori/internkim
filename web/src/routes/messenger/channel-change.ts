import type { ChannelRole } from '$lib/components/channel/channel-api';
import { MessengerRefusal } from '$lib/messenger/messenger-api';
import { userFacingFailure } from '$lib/user-facing-failure';

export function canChangeChannel(role: ChannelRole | undefined, isKeptByCircle: boolean): boolean {
	return (role === 'owner' || role === 'admin') && !isKeptByCircle;
}

export function channelChangeRefusalText(failure: unknown, notManagerText: string, fallback: string): string {
	if (failure instanceof MessengerRefusal && failure.reason === 'not-owner-or-admin') return notManagerText;
	return userFacingFailure('the channel change failed', failure, { failed: fallback });
}
