import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { BuzzAdapter } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/adapter';
import { withRelayAs, closeEveryPooledRelay } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/relay-pool';
import { deleteChannelMessageAsUser } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/user-session';
import { createBuzzPersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/buzz';
import type { ActorCredential, KeptMedia, PersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/gateway';
import { LocalProcesses, startPinnedMessengerRelay, type PinnedMessengerRelay } from '../support/pinned-messenger-relay';

const startupMilliseconds = 120_000;
const conversationMilliseconds = 60_000;
const name = `media-access-${Date.now()}`;
const publicHost = `${name}.example.test`;
const relayURL = `wss://${publicHost}`;
const processes = new LocalProcesses();
const writer = aPerson();
const reader = aPerson();
const outsider = aPerson();
const agentPerson = aPerson();
const editKind = 40003;
const emojiSetKind = 30030;

type Person = ActorCredential & { externalID: string };

let relay: PinnedMessengerRelay | null = null;
let messenger: PersonalGateway;
let agent: BuzzAdapter;
let store: ReturnType<typeof Bun.serve>;
let filesMade = 0;

function aPerson(): Person {
	const secretKey = generateSecretKey();
	return { kind: 'buzz-secret', secret: Buffer.from(secretKey).toString('hex'), externalID: getPublicKey(secretKey) };
}

function aPDFOfItsOwn(): Uint8Array<ArrayBuffer> {
	filesMade += 1;
	return new TextEncoder().encode(`%PDF-1.4\n% file ${filesMade} of ${name}\n%%EOF\n`);
}

// The smallest PNG there is, with a text chunk after its end so each one hashes to itself.
function aPNGOfItsOwn(): Uint8Array<ArrayBuffer> {
	filesMade += 1;
	const red = (filesMade * 37) % 256;
	const picture = Bun.spawnSync(['python3', '-c', `
import sys, zlib, struct
def chunk(kind, data): return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
sys.stdout.buffer.write(b'\\x89PNG\\r\\n\\x1a\\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress((b'\\0' + bytes([${red}, ${filesMade % 256}, 9]) * 2) * 2)) + chunk(b'IEND', b''))
`]);
	return new Uint8Array(picture.stdout);
}

async function sourceOf(bytes: Uint8Array<ArrayBuffer>, contentType: string): Promise<{ url: string; contentType: string }> {
	const id = crypto.randomUUID();
	served.set(id, bytes);
	return { url: `http://127.0.0.1:${store.port}/${id}`, contentType };
}

const served = new Map<string, Uint8Array<ArrayBuffer>>();

function attachmentOf(kept: KeptMedia, filename: string) {
	return { address: kept.address, digest: kept.digest, sizeBytes: kept.sizeBytes, contentType: kept.contentType, filename };
}

async function uploadedBy(person: Person): Promise<KeptMedia> {
	return messenger.uploadMedia(person, await sourceOf(aPDFOfItsOwn(), 'application/pdf'));
}

async function answerFor(person: ActorCredential, address: string): Promise<number> {
	const answer = await messenger.readMedia(person, address, 'bytes=0-0');
	await answer.body?.cancel();
	return answer.status;
}

async function aDirectMessageWithAFile(): Promise<{ conversationID: string; messageID: string; address: string }> {
	const kept = await uploadedBy(writer);
	const direct = await messenger.ensureDirectConversation(writer, [reader.externalID]);
	const message = await messenger.sendMessage(writer, direct.id, 'the plan', undefined, [attachmentOf(kept, 'plan.pdf')]);
	return { conversationID: direct.id, messageID: message.id, address: kept.address };
}

async function aRoomWith(members: Person[]): Promise<string> {
	const room = await messenger.createChannel(writer, {
		name: `${name}-${crypto.randomUUID().slice(0, 8)}`,
		visibility: 'private',
		memberExternalIDs: members.map((member) => member.externalID)
	});
	return room.id;
}

async function connected(adapter: BuzzAdapter): Promise<void> {
	await Reflect.get(adapter, 'relay').connect();
}

beforeAll(async () => {
	store = Bun.serve({
		port: 0,
		hostname: '127.0.0.1',
		fetch(request) {
			const bytes = served.get(new URL(request.url).pathname.slice(1));
			if (!bytes) return new Response(null, { status: 404 });
			return new Response(bytes, { status: 206, headers: { 'content-range': `bytes 0-${bytes.byteLength - 1}/${bytes.byteLength}` } });
		}
	});
	relay = await startPinnedMessengerRelay(processes, name, publicHost);
	process.env.CHATD_BUZZ_RELAY_URL = relayURL;
	process.env.CHATD_BUZZ_RELAY_DIAL_URL = `ws://127.0.0.1:${relay.port}`;
	agent = new BuzzAdapter({ relayURL, privateKeyHex: agentPerson.secret, botDisplayName: 'Agent' });
	await connected(agent);
	messenger = createBuzzPersonalGateway(agent, { relayURL });
}, startupMilliseconds);

afterAll(async () => {
	closeEveryPooledRelay();
	delete process.env.CHATD_BUZZ_RELAY_URL;
	delete process.env.CHATD_BUZZ_RELAY_DIAL_URL;
	store.stop(true);
	await processes.stop();
	await relay?.removeWhatItKept();
}, startupMilliseconds);

describe('a file is read by whoever is in a conversation that names it', () => {
	test('a direct message is opened by the two in it and by nobody else', async () => {
		const { address } = await aDirectMessageWithAFile();

		expect([await answerFor(writer, address), await answerFor(reader, address), await answerFor(outsider, address)]).toEqual([206, 206, 404]);
	}, conversationMilliseconds);

	test('an upload nobody has sent yet is only its uploader\'s', async () => {
		const { address } = await uploadedBy(writer);

		expect([await answerFor(writer, address), await answerFor(reader, address)]).toEqual([206, 404]);
	}, conversationMilliseconds);

	test('whoever leaves a private room no longer opens what was sent there', async () => {
		const room = await aRoomWith([reader]);
		const kept = await uploadedBy(writer);
		await messenger.sendMessage(writer, room, 'for the room', undefined, [attachmentOf(kept, 'room.pdf')]);
		expect(await answerFor(reader, kept.address)).toBe(206);

		await messenger.removeChannelMember(writer, room, reader.externalID);

		expect([await answerFor(writer, kept.address), await answerFor(reader, kept.address)]).toEqual([206, 404]);
	}, conversationMilliseconds);

	test('a file sent to two rooms opens for whoever is in either', async () => {
		const kept = await uploadedBy(writer);
		for (const members of [[reader], [outsider]]) {
			await messenger.sendMessage(writer, await aRoomWith(members), 'the same file', undefined, [attachmentOf(kept, 'both.pdf')]);
		}

		expect([await answerFor(reader, kept.address), await answerFor(outsider, kept.address)]).toEqual([206, 206]);
	}, conversationMilliseconds);

	test('a deleted message takes its file with it', async () => {
		const { conversationID, messageID, address } = await aDirectMessageWithAFile();

		await deleteChannelMessageAsUser({ relayURL, userSecretHex: writer.secret, channelID: conversationID, targetEventId: messageID });

		expect(await answerFor(reader, address)).toBe(404);
	}, conversationMilliseconds);
});

describe('an edited message', () => {
	test('keeps its file through one edit and the next', async () => {
		const { conversationID, messageID, address } = await aDirectMessageWithAFile();

		await messenger.editMessage(writer, conversationID, messageID, 'the plan, corrected');
		expect(await answerFor(reader, address)).toBe(206);

		await Bun.sleep(1100);
		await messenger.editMessage(writer, conversationID, messageID, 'the plan, corrected twice');
		expect([await answerFor(reader, address), await answerFor(outsider, address)]).toEqual([206, 404]);
	}, conversationMilliseconds);

	test('loses it to an edit that names no file, as each one before this did, and has it back once it is edited again', async () => {
		const { conversationID, messageID, address } = await aDirectMessageWithAFile();
		await withRelayAs(relayURL, writer.secret, undefined, (connection) =>
			connection.publish(editKind, 'edited the earlier way', [['h', conversationID], ['e', messageID]])
		);
		expect(await answerFor(reader, address)).toBe(404);

		await Bun.sleep(1100);
		await messenger.editMessage(writer, conversationID, messageID, 'edited again');

		expect(await answerFor(reader, address)).toBe(206);
	}, conversationMilliseconds);
});

describe('what the agent sends', () => {
	test('opens for whoever it wrote to, when the agent uploaded it, and through its own edits', async () => {
		const room = await aRoomWith([reader, agentPerson]);
		const kept = await messenger.uploadMediaAsTheAgent(await sourceOf(aPDFOfItsOwn(), 'application/pdf'));
		const posted = await agent.postChannelMessage(room, 'the report', [attachmentOf(kept, 'report.pdf')]);
		expect([await answerFor(reader, kept.address), await answerFor(outsider, kept.address)]).toEqual([206, 404]);

		await agent.editMessage(agent.encodeThreadId({ channelId: room }), posted.id, 'the report, finished');
		expect(await answerFor(reader, kept.address)).toBe(206);

		await Bun.sleep(1100);
		await agent.recordInteractionResolution(agent.encodeThreadId({ channelId: room }), posted.id, 'ask-1', 'yes');
		expect(await answerFor(reader, kept.address)).toBe(206);
	}, conversationMilliseconds);

	test('is refused when somebody else uploaded it', async () => {
		const room = await aRoomWith([agentPerson]);
		const kept = await uploadedBy(reader);

		await expect(agent.postChannelMessage(room, 'not mine', [attachmentOf(kept, 'theirs.pdf')])).rejects.toThrow();
	}, conversationMilliseconds);

	test('and what is sent to it, it reads under its own key', async () => {
		const room = await aRoomWith([agentPerson]);
		const kept = await uploadedBy(writer);
		await messenger.sendMessage(writer, room, 'read this', undefined, [attachmentOf(kept, 'read.pdf')]);

		expect((await agent.fetchAttachment({ url: kept.address })).status).toBe(200);
	}, conversationMilliseconds);
});

describe('what everybody sees', () => {
	test('a profile picture opens for everyone, until it is replaced', async () => {
		const first = await messenger.uploadMedia(writer, await sourceOf(aPNGOfItsOwn(), 'image/png'));
		const second = await messenger.uploadMedia(writer, await sourceOf(aPNGOfItsOwn(), 'image/png'));
		await messenger.setProfilePicture(writer, first.address);
		expect(await answerFor(outsider, first.address)).toBe(206);

		await Bun.sleep(1100);
		await messenger.setProfilePicture(writer, second.address);

		expect([await answerFor(outsider, first.address), await answerFor(outsider, second.address)]).toEqual([404, 206]);
	}, conversationMilliseconds);

	test('a custom emoji opens for everyone', async () => {
		const kept = await messenger.uploadMedia(writer, await sourceOf(aPNGOfItsOwn(), 'image/png'));
		await withRelayAs(relayURL, writer.secret, undefined, (connection) =>
			connection.publish(emojiSetKind, '', [['d', 'buzz:custom-emoji'], ['emoji', 'shake', kept.address]])
		);

		expect(await messenger.listCustomEmoji(outsider)).toEqual([{ name: 'shake', url: kept.address }]);
		expect(await answerFor(outsider, kept.address)).toBe(206);
	}, conversationMilliseconds);
});
