import { afterAll, beforeAll, expect, test } from 'bun:test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { BuzzAdapter } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/adapter';
import { closeEveryPooledRelay } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/relay-pool';
import { deleteChannelMessageAsUser } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/user-session';
import { createBuzzPersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/buzz';
import type { ActorCredential, PersonalGateway, PersonalInboxPage } from '../../../.dependency/blueclaw/chatd/src/personal/gateway';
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

async function unreadOfInbox(page: PersonalInboxPage = {}): Promise<Record<string, boolean>> {
	const { items } = await messenger.listInbox(reader, page);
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
	expect(await unreadOfInbox()).toEqual({});
	expect(await unreadOfConversations()).toEqual({ [channel.id]: exactlyNone, [direct.id]: exactlyNone });

	const question = await messenger.sendMessage(reader, channel.id, 'a question of mine');
	await messenger.sendMessage(writer, channel.id, 'an answer in its thread', question.id);
	await messenger.sendMessage(writer, channel.id, 'a mention', undefined, [], { externalIDs: [reader.externalID], isEveryone: false });
	const latest = await messenger.sendMessage(writer, channel.id, 'the latest of the channel');
	await messenger.sendMessage(writer, direct.id, 'a direct message');

	expect(await unreadOfConversations()).toEqual({ [channel.id]: { status: 'exact', value: 2 }, [direct.id]: { status: 'exact', value: 1 } });
	expect(await unreadOfInbox()).toEqual({
		'an answer in its thread': true,
		'a mention': true,
		'the latest of the channel': true,
		'a direct message': true
	});
	expect(await unreadOfInbox({ isUnreadOnly: true })).toEqual({
		'an answer in its thread': true,
		'a mention': true,
		'the latest of the channel': true,
		'a direct message': true
	});

	await messenger.markReadThrough(reader, channel.id, latest.id);
	expect(await unreadOfConversations()).toEqual({ [channel.id]: exactlyNone, [direct.id]: { status: 'exact', value: 1 } });
	expect(await unreadOfInbox()).toEqual({
		'an answer in its thread': true,
		'a mention': false,
		'the latest of the channel': false,
		'a direct message': true
	});
	expect(await unreadOfInbox({ isUnreadOnly: true })).toEqual({ 'an answer in its thread': true, 'a direct message': true });

	expect(await messenger.markConversationsRead(reader, [direct.id])).toEqual([direct.id]);
	expect(await unreadOfConversations()).toEqual({ [channel.id]: exactlyNone, [direct.id]: exactlyNone });
	expect(await unreadOfInbox({ isUnreadOnly: true })).toEqual({ 'an answer in its thread': true });

	expect(await messenger.markConversationsRead(reader)).toEqual([channel.id]);
	expect(await unreadOfConversations()).toEqual({ [channel.id]: exactlyNone, [direct.id]: exactlyNone });
	expect(Object.values(await unreadOfInbox())).toEqual([false, false, false, false]);
	expect(await unreadOfInbox({ isUnreadOnly: true })).toEqual({});
}, 60_000);

test('the count is of the messages still there, whatever moment they were signed at', async () => {
	const channel = await messenger.createChannel(writer, { name: `${name}-count`, visibility: 'private', memberExternalIDs: [reader.externalID] });
	const unread = async () => (await unreadOfConversations())[channel.id];
	expect(await unread()).toEqual({ status: 'exact', value: 0 });

	await messenger.sendMessage(writer, channel.id, 'the first');
	const withdrawn = await messenger.sendMessage(writer, channel.id, 'the second');
	const third = await messenger.sendMessage(writer, channel.id, 'the third');
	expect(await unread()).toEqual({ status: 'exact', value: 3 });

	await deleteChannelMessageAsUser({ relayURL, userSecretHex: writer.secret, channelID: channel.id, targetEventId: withdrawn.id });
	expect(await unread()).toEqual({ status: 'exact', value: 2 });

	await messenger.markReadThrough(reader, channel.id, third.id);
	expect(await unread()).toEqual({ status: 'exact', value: 0 });

	const aMinuteAgo = { sendID: crypto.randomUUID(), sentAt: new Date(Date.now() - 60_000) };
	await messenger.sendMessage(writer, channel.id, 'written before the third, delivered after it', undefined, [], undefined, undefined, undefined, aMinuteAgo);
	expect(await unread()).toEqual({ status: 'exact', value: 1 });

	await messenger.markReadThrough(reader, channel.id, third.id);
	expect(await unread()).toEqual({ status: 'exact', value: 0 });

	await Bun.sleep(1100);
	const newest = await messenger.sendMessage(writer, channel.id, 'written and delivered after the third');
	await messenger.markReadThrough(reader, channel.id, third.id);
	expect(await unread()).toEqual({ status: 'exact', value: 1 });

	await messenger.markReadThrough(reader, channel.id, newest.id);
	expect(await unread()).toEqual({ status: 'exact', value: 0 });
}, 60_000);

test('a thread is listed and read whole after more was said elsewhere than one page holds', async () => {
	const [owner = writer, ...members] = Array.from({ length: 3 }, aPerson);
	const writers = [owner, ...members];
	const channel = await messenger.createChannel(owner, {
		name: `${name}-threads`,
		visibility: 'private',
		memberExternalIDs: [reader, ...members].map((person) => person.externalID)
	});
	const briefing = await messenger.sendMessage(owner, channel.id, 'a briefing');
	await messenger.sendMessage(reader, channel.id, 'an answer to it', briefing.id);
	const elsewhere = await messenger.sendMessage(reader, channel.id, 'a question of mine');
	await Bun.sleep(1100);
	for (let sent = 0; sent < 50; sent += 1) {
		await messenger.sendMessage(writers[sent % writers.length] ?? owner, channel.id, `reply ${sent}`, elsewhere.id);
	}

	const newest = await messenger.listMessages(reader, channel.id);
	const roots = await messenger.listThreadRoots(reader, channel.id);
	const thread = await messenger.listThread(reader, channel.id, briefing.id);

	expect(newest.messages.map((message) => message.id)).not.toContain(briefing.id);
	expect(roots.messages.map((message) => message.body).toSorted()).toEqual(['a briefing', 'a question of mine']);
	expect(thread.messages.map((message) => message.body)).toEqual(['a briefing', 'an answer to it']);
	expect(roots.messages.find((message) => message.id === briefing.id)?.lastReplyAt).toBe(thread.messages[1]?.postedAt);
}, 120_000);

test('past a hundred, the count is a lower bound', async () => {
	const writers = Array.from({ length: 4 }, aPerson);
	const [owner = writer, ...members] = writers;
	const channel = await messenger.createChannel(owner, {
		name: `${name}-hundred`,
		visibility: 'private',
		memberExternalIDs: [reader, ...members].map((person) => person.externalID)
	});
	for (let sent = 0; sent < 101; sent += 1) {
		await messenger.sendMessage(writers[sent % writers.length] ?? owner, channel.id, `message ${sent}`);
	}

	expect((await unreadOfConversations())[channel.id]).toEqual({ status: 'at_least', value: 100 });
}, 120_000);
