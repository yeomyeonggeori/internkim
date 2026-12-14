import { mock } from 'bun:test';
import { Window } from 'happy-dom';

const scenario = process.argv[2];
const directory = {
	nameOfMember: new Map(),
	nameOfExternal: new Map(),
	externalsOfMember: new Map(),
	memberOfEmail: new Map([['sample@example.com', 'member-1'], ['bare@example.com', 'member-2']]),
	memberOfExternal: new Map([['account-1', 'member-1'], ['account-2', 'member-2']]),
	pictureOfMember: new Map([['member-1', 'company-1/file/one']])
};
const browser = new Window({ url: 'https://app.example.com' });
const files = new Map<string, Response>();
const resets: (() => void)[] = [];
const waits: (() => void)[] = [];
const signedPaths: string[][] = [];
let directoryReads = 0;
let isDirectoryDown = scenario === 'recovers';
let fileReads = 0;

Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
Reflect.set(globalThis, 'window', browser);
Reflect.set(globalThis, 'location', browser.location);
Reflect.set(globalThis, 'caches', {
	open: async () => ({
		match: async (key: string) => files.get(key)?.clone(),
		put: async (key: string, file: Response) => void files.set(key, file)
	}),
	delete: async () => files.clear()
});
Reflect.set(globalThis, 'setTimeout', (wake: () => void) => waits.push(wake));
URL.createObjectURL = (picture) => `blob:${'size' in picture ? picture.size : 0}`;
Reflect.set(globalThis, 'fetch', async () => {
	fileReads += 1;
	return new Response(new Blob(['face'], { type: 'image/png' }), { headers: { 'Content-Type': 'image/png' } });
});

mock.module('$lib/messenger/cache-scope', () => ({
	adoptRememberedMessengerScope: async () => null,
	messengerCacheKey: () => 'company-1',
	onMessengerCacheReset: (reset: () => void) => resets.push(reset)
}));
mock.module('$lib/messenger/messenger-directory', () => ({
	forgetMessengerDirectory: () => undefined,
	fetchMessengerDirectory: async () => {
		directoryReads += 1;
		if (isDirectoryDown) throw new Error('the record is unreachable');
		return directory;
	}
}));
mock.module('$lib/messenger/messenger-accounts', () => ({
	fetchMessengerAccounts: async () => ({ people: [], agentExternalID: 'agent-account' })
}));
mock.module('$lib/supabase', () => ({ isSupabaseConfigured: () => true }));
mock.module('$lib/transfer/company-transfer', () => ({
	signedPathsForReading: async (paths: string[]) => {
		signedPaths.push(paths);
		return new Map(paths.map((path) => [path, `https://store.example.com/${path}?token=t`]));
	}
}));

if (scenario === 'kept') {
	const { writeKeptAgent, writeKeptPeople } = await import('$lib/stores/person-picture-cache');
	writeKeptPeople(directory, 'company-1');
	writeKeptAgent('agent-account', 'company-1');
	files.set(
		`https://app.example.com/person-picture-file/${encodeURIComponent('company-1/file/one')}`,
		new Response(new Blob(['kept face'], { type: 'image/png' }))
	);
	isDirectoryDown = true;
}

browser.localStorage.setItem('personPicture.signed:company-1', JSON.stringify([['account-1', { avatarURL: 'a', signedURL: 'signed-for-a-removed-copy', expiresAt: Date.now() + 60_000 }]]));

const { personPicture } = await import('$lib/stores/person-picture.svelte');
const settle = () => Bun.sleep(20);
const seen = () => ({
	byMember: personPicture.pictureOf({ memberID: 'member-1' }),
	byEmail: personPicture.pictureOf({ email: ' Sample@Example.com' }),
	byAccount: personPicture.pictureOf({ externalID: 'account-1' }),
	agent: personPicture.pictureOf({ externalID: 'agent-account' }),
	withoutPicture: personPicture.pictureOf({ memberID: 'member-2' }),
	isAwaited: personPicture.isAwaited({ memberID: 'member-1' }),
	isAwaitedWithoutPicture: personPicture.isAwaited({ memberID: 'member-2' })
});

const before = seen();
personPicture.start();
personPicture.start();
await settle();
const after = seen();
isDirectoryDown = false;
if (scenario === 'recovers') {
	for (const wake of waits) wake();
	await settle();
}
const later = seen();
if (scenario === 'moves') {
	for (const reset of resets) reset();
}

console.log(JSON.stringify({ before, after, later, afterReset: seen(), directoryReads, signedPaths, fileReads }));
process.exit(0);