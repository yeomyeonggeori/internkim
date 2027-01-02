import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { BuzzAdapter } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/adapter';
import { closeEveryPooledRelay, withRelayAs } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/relay-pool';
import { NotChannelManager } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/user-channels';
import { createBuzzPersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/buzz';
import type { ActorCredential, PersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/gateway';
import { postAsWebhook } from '../../../.dependency/blueclaw/chatd/src/webhook-post';
import { LocalProcesses, startPinnedMessengerRelay, type PinnedMessengerRelay } from '../support/pinned-messenger-relay';

const startupMilliseconds = 120_000;
const conversationMilliseconds = 60_000;
const name = `webhook-post-${Date.now()}`;
const publicHost = `${name}.example.test`;
const relayURL = `wss://${publicHost}`;
const processes = new LocalProcesses();
const owner = aPerson();
const member = aPerson();
const agentPerson = aPerson();
const webhookAccount = aPerson();
const editMetadataKind = 9002;

type Person = ActorCredential & { externalID: string };

let relay: PinnedMessengerRelay | null = null;
let messenger: PersonalGateway;

function aPerson(): Person {
	const secretKey = generateSecretKey();
	return { kind: 'buzz-secret', secret: Buffer.from(secretKey).toString('hex'), externalID: getPublicKey(secretKey) };
}

async function aPrivateChannel(): Promise<string> {
	const channel = await messenger.createChannel(owner, {
		name: `${name}-${crypto.randomUUID().slice(0, 8)}`,
		visibility: 'private',
		memberExternalIDs: [member.externalID]
	});
	return channel.id;
}

function post(channelID: string, message: string, sendID: string = crypto.randomUUID(), sentAtSeconds = Math.floor(Date.now() / 1000)) {
	return postAsWebhook(relayURL, webhookAccount.secret, { channelID, webhookName: '배포 알림', message, sendID, sentAtSeconds });
}

beforeAll(async () => {
	relay = await startPinnedMessengerRelay(processes, name, publicHost);
	process.env.CHATD_BUZZ_RELAY_URL = relayURL;
	process.env.CHATD_BUZZ_RELAY_DIAL_URL = `ws://127.0.0.1:${relay.port}`;
	const agent = new BuzzAdapter({ relayURL, privateKeyHex: agentPerson.secret, webhookPrivateKeyHex: webhookAccount.secret, botDisplayName: 'Agent' });
	await Reflect.get(agent, 'relay').connect();
	messenger = createBuzzPersonalGateway(agent, { relayURL });
}, startupMilliseconds);

afterAll(async () => {
	closeEveryPooledRelay();
	delete process.env.CHATD_BUZZ_RELAY_URL;
	delete process.env.CHATD_BUZZ_RELAY_DIAL_URL;
	await processes.stop();
	await relay?.removeWhatItKept();
}, startupMilliseconds);

describe('a webhook of a private channel the agent is not in', () => {
	test('posts once whoever manages the channel lets webhooks in, and nobody else can', async () => {
		const channelID = await aPrivateChannel();
		expect(await post(channelID, 'too early')).toEqual({ refusal: 'refused' });
		await expect(messenger.allowWebhooks(member, channelID)).rejects.toBeInstanceOf(NotChannelManager);

		await messenger.allowWebhooks(owner, channelID);
		await messenger.allowWebhooks(owner, channelID);
		expect(await post(channelID, '배포가 끝났습니다')).toHaveProperty('messageID');

		const { messages } = await messenger.listMessages(member, channelID);
		expect(messages.map(({ body, webhook }) => ({ body, webhook }))).toEqual([{ body: '배포가 끝났습니다', webhook: { name: '배포 알림' } }]);
	}, conversationMilliseconds);

	test('leaves one message when the same post is sent again', async () => {
		const channelID = await aPrivateChannel();
		await messenger.allowWebhooks(owner, channelID);
		const sendID = crypto.randomUUID();
		const sentAtSeconds = Math.floor(Date.now() / 1000);

		const first = await post(channelID, '한 번만', sendID, sentAtSeconds);
		const again = await post(channelID, '한 번만', sendID, sentAtSeconds);

		expect(again).toEqual(first);
		expect((await messenger.listMessages(member, channelID)).messages).toHaveLength(1);
	}, conversationMilliseconds);

	test('is no member of it, and its account reads nothing there', async () => {
		const channelID = await aPrivateChannel();
		await messenger.sendMessage(owner, channelID, 'between us');
		await messenger.allowWebhooks(owner, channelID);

		const [channel] = await messenger.listConversations(member, [channelID]);
		const read = await messenger.listMessages(webhookAccount, channelID).then(({ messages }) => messages, () => []);

		expect(channel?.participantExternalIDs?.toSorted()).toEqual([owner.externalID, member.externalID].toSorted());
		expect(read).toEqual([]);
	}, conversationMilliseconds);

	test('is told when the channel was archived', async () => {
		const channelID = await aPrivateChannel();
		await messenger.allowWebhooks(owner, channelID);
		await withRelayAs(relayURL, owner.secret, undefined, (connection) =>
			connection.publish(editMetadataKind, '', [['h', channelID], ['archived', 'true']])
		);

		expect(await post(channelID, 'after the end')).toEqual({ refusal: 'archived' });
	}, conversationMilliseconds);
});
