import { mock } from 'bun:test';

const fetched: string[] = [];
const cached = new Map<string, unknown[]>();
let cachedReader = '';
let resetListener: (() => void) | undefined;
const pendingGates = new Map<string, Array<{ resolve: (messages: unknown[]) => void }>>();

mock.module('$lib/messenger/cache-scope', () => ({
	messengerCacheScope: async () => ({ accountID: 'acct', companyID: 'co' }),
	requireCurrentMessengerScope: async () => {},
	onMessengerCacheReset: (fn: () => void) => {
		resetListener = fn;
		return () => {};
	}
}));
mock.module('$lib/components/channel/channel-api', () => ({
	fetchChannelConversation: async (channelID: string) => {
		fetched.push(channelID);
		const gates = pendingGates.get(channelID);
		if (gates && gates.length > 0) {
			const gate = gates.shift()!;
			const messages = await new Promise<unknown[]>((resolve) => {
				gate.resolve = resolve;
			});
			return {
				conversationID: channelID,
				currentUserID: 'member:me',
				messages,
				hasMoreBefore: false,
				historyCursor: ''
			};
		}
		return {
			conversationID: channelID,
			currentUserID: 'member:me',
			messages: [{ id: `msg-${channelID}`, text: 'hello', sentAt: '2026-10-01T00:00:00Z', sender: { id: 'member:me', name: 'Me' } }],
			hasMoreBefore: false,
			historyCursor: ''
		};
	}
}));
mock.module('$lib/components/channel/channel-message-cache', () => ({
	setCachedMessages: (channelID: string, messages: unknown[]) => {
		cached.set(channelID, messages);
	},
	setCachedReaderID: (readerID: string) => {
		cachedReader = readerID;
	}
}));

const {
	prefetchConversationNow,
	scheduleChannelPrefetch,
	cancelChannelPrefetch
} = await import('../../../src/lib/messenger/channel-intent-prefetch');

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 1. Active channel is ignored
scheduleChannelPrefetch('ch-active', 'ch-active', 15);
await sleep(30);

// 2. Hover then leave before debounce cancels prefetch
scheduleChannelPrefetch('ch-cancelled', 'ch-active', 25);
cancelChannelPrefetch('ch-cancelled');
await sleep(40);

// 3. Hover and stay warms the cache
scheduleChannelPrefetch('ch-warm', 'ch-active', 15);
await sleep(40);

// 4. Re-hovering while fresh is deduplicated
scheduleChannelPrefetch('ch-warm', 'ch-active', 15);
await sleep(40);

const fetchedBeforeReset = [...fetched];

// 5. Cache reset allows prefetching again
resetListener?.();
scheduleChannelPrefetch('ch-warm', 'ch-active', 15);
await sleep(40);

const fetchedAfterReset = [...fetched];

// 6. force: true bypasses an in-flight prefetch and prevents stale completion from clobbering fresh cache
const firstGate = { resolve: (_messages: unknown[]) => {} };
const secondGate = { resolve: (_messages: unknown[]) => {} };
pendingGates.set('ch-race', [firstGate, secondGate]);

const staleRequest = prefetchConversationNow('ch-race');
await sleep(10);
const forcedRequest = prefetchConversationNow('ch-race', { force: true });
await sleep(10);

const samePromise = staleRequest === forcedRequest;
secondGate.resolve([{ id: 'msg-post-delivery', text: 'delivered' }]);
const forcedResult = await forcedRequest;
firstGate.resolve([{ id: 'msg-pre-delivery', text: 'stale' }]);
const staleResult = await staleRequest;

console.log(JSON.stringify({
	fetchedBeforeReset,
	fetchedAfterReset,
	cachedChannels: [...cached.keys()],
	cachedReader,
	forceRace: {
		samePromise,
		forcedResult,
		staleResult,
		cachedRaceIDs: (cached.get('ch-race') as Array<{ id: string }> | undefined)?.map((m) => m.id) ?? []
	}
}));
