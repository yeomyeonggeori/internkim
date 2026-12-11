import { waitForCompanyApp } from '$lib/host-bridge';
import { messengerCacheKey, onMessengerCacheReset } from '$lib/messenger/cache-scope';
import { sendChannelMessage } from './channel-api';
import { heldMessageStorage } from './held-message-storage';
import { createHeldMessages, type HeldMessageClaim } from './held-messages.svelte';

function webLockClaim(): HeldMessageClaim | undefined {
	if (typeof navigator === 'undefined' || !('locks' in navigator)) return undefined;
	const locks = navigator.locks;
	return async (scopeKey, work) => {
		await locks.request(`messenger-held-messages:${scopeKey}`, () => work());
	};
}

export const heldMessages = createHeldMessages({
	deliver: (message) =>
		sendChannelMessage(message.text, message.attachments, message.channelID, message.threadRootID, message.mentions, {
			sendID: message.sendID,
			sentAt: message.sentAt
		}),
	waitForCompanyApp,
	storage: heldMessageStorage,
	claim: webLockClaim(),
	currentScopeKey: messengerCacheKey,
	newID: () => `pending-held-${crypto.randomUUID()}`
});

onMessengerCacheReset(() => heldMessages.forgetAll());
