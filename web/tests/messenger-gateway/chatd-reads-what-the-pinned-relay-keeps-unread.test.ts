import { afterAll, beforeAll, expect, test } from 'bun:test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { BuzzAdapter } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/adapter';
import { closeEveryPooledRelay } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/relay-pool';
import { createBuzzPersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/buzz';
import type { ActorCredential, PersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/gateway';
import { LocalProcesses, startPinnedMessengerRelay, type PinnedMessengerRelay } from '../support/pinned-messenger-relay';

const startupMilliseconds = 120_000;
const name = `chatd-unread-${Date.now()}`;
const publicHost = `${name}.example.test`;
const relayURL = `wss://${publicHost}`;
const processes = new LocalProcesses();
const reader = aPerson();
const writer = aPerson();

let relay: PinnedMessengerRelay | null = null;
let messenger: PersonalGateway;

function aPerson(): ActorCredential & { externalID: string } {
	const secretKey = generateSecretKey();
	return { kind: 'buzz-secret', secret: Buffer.from(secretKey).toString('hex'), externalID: getPublicKey(secretKey) };
}

async function unreadOfConversations(): Promise<Record<string, unknown>> {
	const conversations = await messenger.listConversations(reader);
	return Object.fromEntries(conversations.map((conversation) => [conversation.id, conversation.unread]));
}

async function unreadOfInbox(): Promise<Record<string, boolean>> {
	const { items } = await messenger.listInbox(reader);
	return Object.fromEntries(items.map((item) => [item.message.body, item.isUnread]));
}

beforeAll(async () => {
	relay = await startPinnedMessengerRelay(processes, name, publicHost);
	process.env.CHATD_BUZZ_RELAY_URL = relayURL;
	process.env.CHATD_BUZZ_RELAY_DIAL_URL = `ws://127.0.0.1:${relay.port}`;
	const agent = new BuzzAdapter({ relayURL, privateKeyHex: aPerson().secret, botDisplayName: 'Agent' });
	messenger = createBuzzPersonalGateway(agent, { relayURL });
}, startupMilliseconds);

afterAll(async () => {
	closeEveryPooledRelay();
	delete process.env.CHATD_BUZZ_RELAY_URL;
	delete process.env.CHATD_BUZZ_RELAY_DIAL_URL;
	await processes.stop();
	await relay?.removeWhatItKept();
}, startupMilliseconds);

test('what is unread shows in the conversations and the inbox, and clears when it is read', async () => {
	const channel = await messenger.createChannel(writer, { name, visibility: 'private', memberExternalIDs: [reader.externalID] });
	const direct = await messenger.ensureDirectConversation(writer, [reader.externalID]);
	const exactlyNone = { status: 'exact', value: 0 };
	const atLeastOne = { status: 'at_least', value: 1 };
	expect(await unreadOfInbox()).toEqual({});
	expect(await unreadOfConversations()).toEqual({ [channel.id]: exactlyNone, [direct.id]: exactlyNone });

	const question = await messenger.sendMessage(reader, channel.id, 'a question of mine');
	await messenger.sendMessage(writer, channel.id, 'an answer in its thread', question.id);
	await messenger.sendMessage(writer, channel.id, 'a mention', undefined, [], { externalIDs: [reader.externalID], isEveryone: false });
	const latest = await messenger.sendMessage(writer, channel.id, 'the latest of the channel');
	await messenger.sendMessage(writer, direct.id, 'a direct message');

	expect(await unreadOfConversations()).toEqual({ [channel.id]: atLeastOne, [direct.id]: atLeastOne });
	expect(await unreadOfInbox()).toEqual({
		'an answer in its thread': true,
		'a mention': true,
		'the latest of the channel': true,
		'a direct message': true
	});

	await messenger.markReadThrough(reader, channel.id, latest.id);
	expect(await unreadOfConversations()).toEqual({ [channel.id]: exactlyNone, [direct.id]: atLeastOne });
	expect(await unreadOfInbox()).toEqual({
		'an answer in its thread': true,
		'a mention': false,
		'the latest of the channel': false,
		'a direct message': true
	});

	const marked = await messenger.markEveryConversationRead(reader);
	expect(marked.toSorted()).toEqual([channel.id, direct.id].toSorted());
	expect(await unreadOfConversations()).toEqual({ [channel.id]: exactlyNone, [direct.id]: exactlyNone });
	expect(Object.values(await unreadOfInbox())).toEqual([false, false, false, false]);
}, 60_000);
