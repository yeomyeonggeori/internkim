import type { ChannelConversation, ChannelMessage } from '$lib/components/channel/channel-api';
import { messagePlainText } from '$lib/messenger/message-plain-text';

export type AssistantSession = {
	rootID: string;
	title: string;
	lastActivityAt: string;
};

export function sessionsOf(conversation: ChannelConversation): AssistantSession[] {
	const latestReplyAtByRoot = latestReplyTimesOf(conversation.messages);
	return conversation.messages
		.filter((message) => !message.threadRootId && !message.isTemporary)
		.map((root) => ({
			rootID: root.id,
			title: titleOf(root),
			lastActivityAt: laterOf(root.sentAt, latestReplyAtByRoot.get(root.id) ?? root.lastReplyAt)
		}))
		.sort((first, second) => Date.parse(second.lastActivityAt) - Date.parse(first.lastActivityAt));
}

function latestReplyTimesOf(messages: ChannelMessage[]): Map<string, string> {
	const latest = new Map<string, string>();
	for (const message of messages) {
		if (!message.threadRootId) continue;
		latest.set(message.threadRootId, laterOf(message.sentAt, latest.get(message.threadRootId)));
	}
	return latest;
}

function laterOf(first: string, second: string | undefined): string {
	if (second === undefined) return first;
	return Date.parse(second) > Date.parse(first) ? second : first;
}

function titleOf(root: ChannelMessage): string {
	const firstLine = root.text.split('\n').find((line) => messagePlainText(line) !== '');
	return firstLine ? messagePlainText(firstLine) : (root.attachments?.[0]?.filename ?? '');
}
