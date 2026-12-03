import { browser } from '$app/environment';
import type { Load } from '@sveltejs/kit';
import { fetchConversations } from '$lib/components/channel/channel-api';
import { messengerCacheScope, onMessengerCacheReset, requireCurrentMessengerScope } from '$lib/messenger/cache-scope';
import { keepCachedConversations } from '$lib/messenger/conversation-list-cache';

const preloadTTLMs = 15_000;

let inFlight: Promise<void> | null = null;
let lastWarmedAt = 0;
let lastWarmedScope = '';
let generation = 0;

onMessengerCacheReset(() => {
	generation += 1;
	inFlight = null;
	lastWarmedAt = 0;
	lastWarmedScope = '';
});

function warmConversationList(): void {
	if (inFlight) return;
	const startedGeneration = generation;
	const request = (async () => {
		try {
			const scope = await messengerCacheScope();
			if (startedGeneration !== generation) return;
			if (lastWarmedScope === scope.key && Date.now() - lastWarmedAt < preloadTTLMs) return;
			const conversations = await fetchConversations();
			await requireCurrentMessengerScope(scope);
			if (startedGeneration !== generation) return;
			keepCachedConversations(scope, conversations);
			lastWarmedScope = scope.key;
			lastWarmedAt = Date.now();
		} catch {
			// Best-effort hover preload; messenger.svelte handles live load and errors on mount.
		}
	})();
	inFlight = request;
	void request.finally(() => {
		if (inFlight === request) inFlight = null;
	});
}

export const load: Load = async ({ parent }) => {
	const { session } = await parent();
	if (browser && session?.authenticated) {
		warmConversationList();
	}
	return {};
};
