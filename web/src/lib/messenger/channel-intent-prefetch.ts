import { fetchChannelConversation } from '$lib/components/channel/channel-api';
import { setCachedMessages, setCachedReaderID } from '$lib/components/channel/channel-message-cache';
import { messengerCacheScope, onMessengerCacheReset, requireCurrentMessengerScope } from './cache-scope';

const intentDebounceMs = 75;
const freshPrefetchTTLMs = 20_000;

const prefetchedAtByChannel = new Map<string, number>();
const inFlightByChannel = new Map<string, Promise<boolean>>();
const requestSequenceByChannel = new Map<string, number>();
let pendingChannelID: string | undefined;
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;

function clearPendingTimer(): void {
	if (pendingTimer !== undefined) {
		clearTimeout(pendingTimer);
		pendingTimer = undefined;
	}
	pendingChannelID = undefined;
}

export function resetChannelIntentPrefetch(): void {
	generation += 1;
	clearPendingTimer();
	prefetchedAtByChannel.clear();
	inFlightByChannel.clear();
	requestSequenceByChannel.clear();
}

onMessengerCacheReset(resetChannelIntentPrefetch);

export function prefetchConversationNow(channelID: string, options: { force?: boolean } = {}): Promise<boolean> {
	if (!channelID) return Promise.resolve(false);
	if (!options.force) {
		const prefetchedAt = prefetchedAtByChannel.get(channelID);
		if (prefetchedAt !== undefined && Date.now() - prefetchedAt < freshPrefetchTTLMs) {
			return Promise.resolve(false);
		}
		const existing = inFlightByChannel.get(channelID);
		if (existing) return existing;
	}

	const startedGeneration = generation;
	const sequence = (requestSequenceByChannel.get(channelID) ?? 0) + 1;
	requestSequenceByChannel.set(channelID, sequence);
	const request = (async (): Promise<boolean> => {
		try {
			const scope = await messengerCacheScope();
			if (startedGeneration !== generation || requestSequenceByChannel.get(channelID) !== sequence) return false;
			const conversation = await fetchChannelConversation(channelID);
			await requireCurrentMessengerScope(scope);
			if (startedGeneration !== generation || requestSequenceByChannel.get(channelID) !== sequence) return false;
			setCachedMessages(channelID, conversation.messages, { hasMoreBefore: conversation.hasMoreBefore });
			if (conversation.currentUserID) setCachedReaderID(conversation.currentUserID);
			prefetchedAtByChannel.set(channelID, Date.now());
			return true;
		} catch {
			return false;
		}
	})();
	inFlightByChannel.set(channelID, request);
	void request.finally(() => {
		if (inFlightByChannel.get(channelID) === request) {
			inFlightByChannel.delete(channelID);
		}
	});
	return request;
}

export function scheduleChannelPrefetch(
	channelID: string | undefined,
	activeChannelID: string | undefined,
	debounceMs = intentDebounceMs
): void {
	clearPendingTimer();
	if (!channelID || channelID === activeChannelID) return;
	const prefetchedAt = prefetchedAtByChannel.get(channelID);
	if (prefetchedAt !== undefined && Date.now() - prefetchedAt < freshPrefetchTTLMs) return;
	if (inFlightByChannel.has(channelID)) return;
	pendingChannelID = channelID;
	pendingTimer = setTimeout(() => {
		const target = pendingChannelID;
		clearPendingTimer();
		if (target) void prefetchConversationNow(target);
	}, debounceMs);
}

export function cancelChannelPrefetch(channelID?: string): void {
	if (channelID !== undefined && pendingChannelID !== channelID) return;
	clearPendingTimer();
}
