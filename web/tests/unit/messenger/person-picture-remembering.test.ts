import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';

let originalState: unknown;
let personPicture: {
	rememberExternals(externalIDs: string[]): Promise<void>;
	pictureOfExternal(externalID: string): string;
	pictureOf(person: { memberID?: string; email?: string; externalID?: string }): string;
};

const answers = new Map<string, () => Promise<string>>();
const askedFor: string[] = [];
const avatarURLOfExternal = new Map<string, string>();

const centralPlane = { ...(await import('$lib/supabase')) };
const messengerAPI = { ...(await import('$lib/messenger/messenger-api')) };
const messengerAccounts = { ...(await import('$lib/messenger/messenger-accounts')) };

function avatarOf(externalID: string): string {
	return `https://relay.example.com/media/${externalID}.png`;
}

function signedOf(externalID: string): string {
	return `${avatarOf(externalID)}?token=t`;
}

function timesAsked(externalID: string): number {
	return askedFor.filter((avatarURL) => avatarURL === avatarOf(externalID)).length;
}

mock.module('$lib/supabase', () => ({ ...centralPlane, isSupabaseConfigured: () => true }));

mock.module('$lib/messenger/messenger-accounts', () => ({
	fetchMessengerAccounts: () =>
		Promise.resolve({
			agentExternalID: '',
			people: [...avatarURLOfExternal].map(([externalID, avatarURL]) => ({ externalID, name: externalID, avatarURL }))
		})
}));

mock.module('$lib/messenger/messenger-api', () => ({
	...messengerAPI,
	signedMessengerPicture: (avatarURL: string) => {
		askedFor.push(avatarURL);
		return answers.get(avatarURL)?.() ?? Promise.resolve(`${avatarURL}?token=t`);
	}
}));

beforeAll(async () => {
	originalState = Reflect.get(globalThis, '$state');
	Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
	for (const externalID of ['drawn-account', 'flaky-account']) avatarURLOfExternal.set(externalID, avatarOf(externalID));
	avatarURLOfExternal.set('bare-account', '');
	({ personPicture } = await import('$lib/stores/person-picture.svelte'));
	await personPicture.rememberExternals(['drawn-account', 'bare-account', 'unlisted-account']);
});

afterAll(() => {
	mock.module('$lib/supabase', () => centralPlane);
	mock.module('$lib/messenger/messenger-api', () => messengerAPI);
	mock.module('$lib/messenger/messenger-accounts', () => messengerAccounts);
	if (originalState === undefined) Reflect.deleteProperty(globalThis, '$state');
	else Reflect.set(globalThis, '$state', originalState);
});

describe('a picture the messenger names', () => {
	test('is drawn from the address the reader signed for', () => {
		expect(personPicture.pictureOfExternal('drawn-account')).toBe(signedOf('drawn-account'));
	});

	test('is asked after once, however many surfaces want it', async () => {
		await personPicture.rememberExternals(['drawn-account']);
		await personPicture.rememberExternals(['drawn-account']);
		expect(timesAsked('drawn-account')).toBe(1);
	});

	test.each(['bare-account', 'unlisted-account'])('%s, which the people list names no picture for, is never asked after', (externalID) => {
		expect(askedFor).toEqual([avatarOf('drawn-account')]);
		expect(personPicture.pictureOfExternal(externalID)).toBe('');
	});

	test('a person placed by their account alone is drawn by it, with no directory to go through', () => {
		expect(personPicture.pictureOf({ externalID: 'drawn-account' })).toBe(signedOf('drawn-account'));
		expect(personPicture.pictureOf({ externalID: 'nobody' })).toBe('');
	});

	test('that did not come is asked again next time', async () => {
		answers.set(avatarOf('flaky-account'), () => Promise.reject(new Error('the app answered 502')));
		await personPicture.rememberExternals(['flaky-account']);
		expect(personPicture.pictureOfExternal('flaky-account')).toBe('');

		answers.delete(avatarOf('flaky-account'));
		await personPicture.rememberExternals(['flaky-account']);
		expect(personPicture.pictureOfExternal('flaky-account')).toBe(signedOf('flaky-account'));
		expect(timesAsked('flaky-account')).toBe(2);
	});
});
