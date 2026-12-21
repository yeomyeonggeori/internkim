import type { ChannelSummary } from '$lib/components/channel/channel-api';
import type { Change } from '$lib/own-changes';
import type { MessengerReadCount } from './messenger-api';

const nothingUnread: MessengerReadCount = { status: 'exact', value: 0 };

export function isNothingUnread(unread: MessengerReadCount | undefined): boolean {
	return unread?.status === 'exact' && unread.value === 0;
}

export const readConversation: Change<ChannelSummary> = (conversation) =>
	isNothingUnread(conversation.unread) ? conversation : { ...conversation, unread: nothingUnread };

export function hiddenConversation(isHidden: boolean): Change<ChannelSummary> {
	return (conversation) => (conversation.isHidden === isHidden ? conversation : { ...conversation, isHidden });
}

export const leftConversation: Change<ChannelSummary> = () => undefined;
