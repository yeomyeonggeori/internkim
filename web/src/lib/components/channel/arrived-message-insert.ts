import type { CompanyEvent } from '$lib/company-event';
import type { ChannelMessage } from './channel-api';

export type ArrivalDecision =
	| { kind: 'read-again' }
	| { kind: 'ignore' }
	| {
			kind: 'show';
			messages: ChannelMessage[];
			cachedMessages: ChannelMessage[] | undefined;
			isLatest: boolean;
			isReadAgainToo: boolean;
	  };

export type ArrivalState = {
	isShowingTheConversation: boolean;
	channelGeneration: () => number;
	messages: () => ChannelMessage[];
	cachedMessages: () => ChannelMessage[] | undefined;
	isReadUnderWay: () => boolean;
	isMine: (message: ChannelMessage) => boolean;
	agentExternalID: () => string | undefined;
	decode: (arrival: CompanyEvent) => Promise<ChannelMessage | undefined>;
};

export function messagesWithArrived(messages: ChannelMessage[], arrived: ChannelMessage): ChannelMessage[] {
	if (messages.some((message) => message.id === arrived.id)) return messages;
	const arrivedAt = Date.parse(arrived.sentAt);
	const position = messages.findLastIndex((message) => Date.parse(message.sentAt) <= arrivedAt) + 1;
	return [...messages.slice(0, position), arrived, ...messages.slice(position)];
}

export function isReadAgainAfterArrival(arrived: ChannelMessage, agentExternalID: string | undefined): boolean {
	const isFromTheAgent = agentExternalID !== undefined && arrived.sender.externalID === agentExternalID;
	return isFromTheAgent || (arrived.attachments ?? []).length > 0;
}

export async function decideOnArrival(event: CompanyEvent, state: ArrivalState): Promise<ArrivalDecision> {
	if (!state.isShowingTheConversation) return { kind: 'read-again' };
	if (event.message === undefined) return { kind: 'read-again' };
	const generation = state.channelGeneration();
	const arrived = await decodedArrival(event, state.decode);
	if (state.channelGeneration() !== generation) return { kind: 'ignore' };
	if (!arrived || state.isMine(arrived)) return { kind: 'read-again' };
	const messages = messagesWithArrived(state.messages(), arrived);
	const cached = state.cachedMessages();
	return {
		kind: 'show',
		messages,
		cachedMessages: cached === undefined ? undefined : messagesWithArrived(cached, arrived),
		isLatest: messages.at(-1)?.id === arrived.id,
		isReadAgainToo: state.isReadUnderWay() || isReadAgainAfterArrival(arrived, state.agentExternalID())
	};
}

async function decodedArrival(
	event: CompanyEvent,
	decode: ArrivalState['decode']
): Promise<ChannelMessage | undefined> {
	try {
		return await decode(event);
	} catch (failure) {
		console.warn('an arrived message could not be shown, so the conversation is read again', {
			channelId: event.conversationID,
			failure
		});
		return undefined;
	}
}
