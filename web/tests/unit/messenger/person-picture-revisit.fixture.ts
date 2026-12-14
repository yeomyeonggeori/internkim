import { mock } from 'bun:test';

import { keptPictureOf } from '$lib/stores/person-picture-cache';

const scope = 'company-1';
const askedWith: string[] = [];

const centralPlane = { ...(await import('$lib/supabase')) };
const messengerAPI = { ...(await import('$lib/messenger/messenger-api')) };
const messengerAccounts = { ...(await import('$lib/messenger/messenger-accounts')) };
const cacheScope = { ...(await import('$lib/messenger/cache-scope')) };

function storageWith(entries: Map<string, string>): Storage {
	return {
		get length() {
			return entries.size;
		},
		clear: () => entries.clear(),
		getItem: (key: string) => entries.get(key) ?? null,
		key: (index: number) => [...entries.keys()][index] ?? null,
		removeItem: (key: string) => {
			entries.delete(key);
		},
		setItem: (key: string, value: string) => {
			entries.set(key, value);
		}
	};
}

mock.module('$lib/supabase', () => ({ ...centralPlane, isSupabaseConfigured: () => true }));

mock.module('$lib/messenger/cache-scope', () => ({
	...cacheScope,
	messengerCacheKey: () => scope
}));

mock.module('$lib/messenger/messenger-accounts', () => ({
	fetchMessengerAccounts: () =>
		Promise.resolve({
			agentExternalID: '',
			people: [
			{ externalID: 'unchanged-account', name: 'unchanged-account', avatarURL: 'https://relay.example.com/media/same.png' },
			{ externalID: 'changed-account', name: 'changed-account', avatarURL: 'https://relay.example.com/media/new.png' },
			{ externalID: 'removed-account', name: 'removed-account', avatarURL: 'https://relay.example.com/media/removed.png' },
			{ externalID: 'expired-account', name: 'expired-account', avatarURL: 'https://relay.example.com/media/kept.png' }
		]
		})
}));

mock.module('$lib/messenger/messenger-api', () => ({
	...messengerAPI,
	signedMessengerPicture: (avatarURL: string) => {
		askedWith.push(avatarURL);
		return Promise.resolve(`${avatarURL}?signed=now`);
	}
}));

const avatar = (name: string) => `https://relay.example.com/media/${name}.png`;
const halfAnHourAgo = Date.now() - 30 * 60 * 1000;
const keptUnchanged = keptPictureOf(avatar('same'), 'signed-earlier', halfAnHourAgo);
const keptOnEarlierVisit = [
	['unchanged-account', keptUnchanged],
	['changed-account', keptPictureOf(avatar('old'), 'signed-earlier')],
	['expired-account', keptPictureOf(avatar('kept'), 'signed-earlier', Date.now() - 2 * 24 * 60 * 60 * 1000)]
];
const keptByTheReleaseBefore = [
	['removed-account', { address: 'company-1/shared/person-picture/removed.png', ...keptPictureOf(avatar('removed'), 'signed-for-a-removed-copy', Date.now() + 60 * 60 * 1000) }]
];
const storage = storageWith(
	new Map([
		[`personPicture.signed:${scope}`, JSON.stringify(keptByTheReleaseBefore)],
		[`personPicture.opened:${scope}`, JSON.stringify(keptOnEarlierVisit)]
	])
);
Object.defineProperty(globalThis, 'window', {
	value: { localStorage: storage },
	configurable: true,
	writable: true
});
Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
const { personPicture } = await import('$lib/stores/person-picture.svelte');
await personPicture.rememberExternals(['unchanged-account', 'changed-account', 'removed-account', 'expired-account']);

const keptAfterwards = new Map<string, { expiresAt: number }>(JSON.parse(storage.getItem(`personPicture.opened:${scope}`) ?? '[]'));

console.log(JSON.stringify({
	askedWith,
	removed: personPicture.pictureOfExternal('removed-account'),
	isReusedAddressGivenMoreTime: keptAfterwards.get('unchanged-account')?.expiresAt !== keptUnchanged.expiresAt,
	unchanged: personPicture.pictureOfExternal('unchanged-account'),
	changed: personPicture.pictureOfExternal('changed-account'),
	expired: personPicture.pictureOfExternal('expired-account')
}));

export {};
