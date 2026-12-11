import type { ChannelMessage } from './channel-api';
import { messagesWithArrived } from './arrived-message-insert';

export function withMessagesReplaced(
	messages: ChannelMessage[],
	changed: readonly ChannelMessage[],
	withdrawnIDs: readonly string[]
): ChannelMessage[] {
	const withdrawn = new Set(withdrawnIDs);
	const changedOf = new Map(changed.map((message) => [message.id, message]));
	return messages.filter((message) => !withdrawn.has(message.id)).map((message) => changedOf.get(message.id) ?? message);
}

export function withMessagesChanged(
	messages: ChannelMessage[],
	changed: readonly ChannelMessage[],
	withdrawnIDs: readonly string[]
): ChannelMessage[] {
	const replaced = withMessagesReplaced(messages, changed, withdrawnIDs);
	const known = new Set(replaced.map((message) => message.id));
	const oldestShownAt = replaced[0] ? Date.parse(replaced[0].sentAt) : Number.NEGATIVE_INFINITY;
	return changed
		.filter((message) => !known.has(message.id) && Date.parse(message.sentAt) >= oldestShownAt)
		.reduce(messagesWithArrived, replaced);
}
