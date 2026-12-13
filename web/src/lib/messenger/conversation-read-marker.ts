export type ReadThrough = (conversationID: string, messageID: string, threadRootID?: string) => Promise<void>;

export type ReadMarker = {
	mark: (conversationID: string, messageID: string, threadRootID?: string) => Promise<boolean>;
	forget: (conversationID: string) => void;
};

export type ReadThroughTarget = {
	messageID: string;
	threadRootID?: string;
};

export function readThroughTarget(options: {
	activeChannelID: string | undefined;
	messagesChannelID: string | undefined;
	isPageVisible: boolean;
	isSuppressed: boolean;
	isAwayFromLatest: boolean;
	latestMessageID: string | undefined;
	threadChannelID?: string | undefined;
	threadRootID?: string | undefined;
}): ReadThroughTarget | null {
	if (
		!options.isPageVisible ||
		options.isSuppressed ||
		options.isAwayFromLatest ||
		!options.latestMessageID ||
		options.messagesChannelID !== options.activeChannelID
	) {
		return null;
	}
	if (options.threadRootID !== undefined) {
		if (options.threadChannelID !== options.activeChannelID) return null;
		return { messageID: options.latestMessageID, threadRootID: options.threadRootID };
	}
	return { messageID: options.latestMessageID };
}

export function createReadMarker(mark: ReadThrough): ReadMarker {
	const markedThrough = new Map<string, string>();
	const contextOf = (conversationID: string, threadRootID = '') => `${conversationID} ${threadRootID}`;
	const markOnce: ReadMarker['mark'] = async (conversationID, messageID, threadRootID) => {
		const context = contextOf(conversationID, threadRootID);
		const previous = markedThrough.get(context);
		if (previous === messageID) return false;
		markedThrough.set(context, messageID);
		try {
			await mark(conversationID, messageID, threadRootID);
		} catch (failure) {
			if (previous === undefined) markedThrough.delete(context);
			else markedThrough.set(context, previous);
			throw failure;
		}
		return true;
	};
	return { mark: markOnce, forget: (conversationID) => markedThrough.delete(contextOf(conversationID)) };
}

export type ReadableMessage = { id: string; sentAt: string; threadRootId?: string };

const pendingMessagePrefix = 'pending-';

export function latestSettledOf(messages: ReadableMessage[]): ReadableMessage | undefined {
	return latestOf(messages.filter((message) => !message.id.startsWith(pendingMessagePrefix)));
}

export function latestSentAt(messages: ReadableMessage[]): string {
	return latestOf(messages)?.sentAt ?? '';
}

function latestOf(messages: ReadableMessage[]): ReadableMessage | undefined {
	let latest: ReadableMessage | undefined;
	let latestMilliseconds = Number.NEGATIVE_INFINITY;
	for (const message of messages) {
		const sentAtMilliseconds = Date.parse(message.sentAt);
		if (sentAtMilliseconds > latestMilliseconds) {
			latest = message;
			latestMilliseconds = sentAtMilliseconds;
		}
	}
	return latest;
}
