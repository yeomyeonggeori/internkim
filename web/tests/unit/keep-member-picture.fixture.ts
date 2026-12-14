import { mock } from 'bun:test';

const scenario = process.argv[2];
const heldAccounts = scenario === 'no-account' ? [] : ['old-account', 'current-account'];
const people = {
	'no-account': [],
	pictured: [{ externalID: 'current-account', name: '이샘플', avatarURL: 'https://relay.example.com/face.png' }],
	unreadable: [{ externalID: 'current-account', name: '이샘플', avatarURL: 'https://relay.example.com/face.png' }],
	bare: [{ externalID: 'current-account', name: '이샘플' }],
	unlisted: []
}[scenario];
const sent: string[] = [];

Reflect.set(globalThis, 'fetch', async () => new Response(new Blob(['messenger face'], { type: 'image/png' })));
mock.module('$lib/messenger/messenger-directory', () => ({
	fetchMessengerDirectory: async () => ({}),
	accountsHeldBy: () => heldAccounts
}));
mock.module('$lib/messenger/messenger-accounts', () => ({ fetchMessengerAccounts: async () => ({ people, agentExternalID: '' }) }));
mock.module('$lib/messenger/messenger-api', () => ({
	signedMessengerPicture: async () => {
		if (scenario === 'unreadable') throw new Error('the messenger refused the picture');
		return 'https://store.example.com/face';
	}
}));
mock.module('$lib/avatar-gradient/drawn-picture', () => ({ drawnPictureOf: async () => new Blob(['drawn face'], { type: 'image/png' }) }));
mock.module('$lib/profile/send-member-picture', () => ({ sendMemberPicture: async (picture: Blob) => void sent.push(await picture.text()) }));

const { keepMemberPicture } = await import('$lib/profile/keep-member-picture');
const refusal = await keepMemberPicture('sample@example.com').then(
	() => '',
	(failure: Error) => failure.name
);
console.log(JSON.stringify({ sent, refusal }));

export {};