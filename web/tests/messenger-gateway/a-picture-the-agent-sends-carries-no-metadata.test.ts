import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { BuzzAdapter } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/adapter';
import { closeEveryPooledRelay } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/relay-pool';
import { createBuzzPersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/buzz';
import type { ActorCredential, PersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/gateway';
import { LocalProcesses, startPinnedMessengerRelay, type PinnedMessengerRelay } from '../support/pinned-messenger-relay';

const startupMilliseconds = 120_000;
const conversationMilliseconds = 60_000;
const name = `agent-picture-${Date.now()}`;
const publicHost = `${name}.example.test`;
const relayURL = `wss://${publicHost}`;
const processes = new LocalProcesses();
const agentSecretKey = generateSecretKey();
const reader = aPerson();
const privateText = 'taken at the office';
const onePixelWebP = new Uint8Array(Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64'));

type Picture = { filename: string; contentType: string; bytes: Uint8Array<ArrayBuffer> };

let relay: PinnedMessengerRelay | null = null;
let messenger: PersonalGateway;
let agent: BuzzAdapter;
let store: ReturnType<typeof Bun.serve>;
let room = '';
let served = new Uint8Array();

function aPerson(): ActorCredential & { externalID: string } {
	const secretKey = generateSecretKey();
	return { kind: 'buzz-secret', secret: Buffer.from(secretKey).toString('hex'), externalID: getPublicKey(secretKey) };
}

function encodedPicture(encoding: string[]): Uint8Array<ArrayBuffer> {
	const made = Bun.spawnSync([
		'ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=32x16', '-frames:v', '1', '-bitexact', ...encoding, '-'
	]);
	if (made.exitCode !== 0) throw new Error(`ffmpeg made no picture: ${made.stderr.toString()}`);
	return new Uint8Array(made.stdout);
}

function withBytesAt(bytes: Uint8Array<ArrayBuffer>, offset: number, inserted: Buffer): Uint8Array<ArrayBuffer> {
	return new Uint8Array(Buffer.concat([bytes.subarray(0, offset), inserted, bytes.subarray(offset)]));
}

function pngWithAComment(): Uint8Array<ArrayBuffer> {
	const payload = Buffer.from(`tEXtComment\0${privateText}`, 'latin1');
	const chunk = Buffer.alloc(payload.length + 8);
	chunk.writeUInt32BE(payload.length - 4, 0);
	payload.copy(chunk, 4);
	chunk.writeUInt32BE(Bun.hash.crc32(payload), payload.length + 4);
	const endOfHeaderChunk = 33;
	return withBytesAt(encodedPicture(['-c:v', 'png', '-f', 'image2pipe']), endOfHeaderChunk, chunk);
}

function jpegWithAComment(): Uint8Array<ArrayBuffer> {
	const comment = Buffer.from(privateText);
	const segment = Buffer.concat([Buffer.from([0xff, 0xfe, 0, comment.length + 2]), comment]);
	return withBytesAt(encodedPicture(['-c:v', 'mjpeg', '-f', 'image2pipe']), 2, segment);
}

function webpWithXMP(): Uint8Array<ArrayBuffer> {
	const payload = Buffer.from(privateText.padEnd(20));
	const chunk = Buffer.concat([Buffer.from('XMP '), Buffer.from([payload.length, 0, 0, 0]), payload]);
	const tagged = withBytesAt(onePixelWebP, onePixelWebP.length, chunk);
	new DataView(tagged.buffer).setUint32(4, tagged.length - 8, true);
	return tagged;
}

function gifWithAComment(): Uint8Array<ArrayBuffer> {
	const animation = encodedPicture(['-f', 'gif']);
	const endOfColourTable = 13 + 3 * 2 ** ((animation[10] & 0x07) + 1);
	const comment = Buffer.from(privateText);
	return withBytesAt(animation, endOfColourTable, Buffer.concat([Buffer.from([0x21, 0xfe, comment.length]), comment, Buffer.from([0])]));
}

const pictures: [string, () => Picture][] = [
	['PNG', () => ({ filename: 'chart.png', contentType: 'image/png', bytes: pngWithAComment() })],
	['JPEG', () => ({ filename: 'photo.jpg', contentType: 'image/jpeg', bytes: jpegWithAComment() })],
	['WebP', () => ({ filename: 'drawing.webp', contentType: 'image/webp', bytes: webpWithXMP() })],
	['GIF', () => ({ filename: 'dance.gif', contentType: 'image/gif', bytes: gifWithAComment() })]
];

function imetaOf(tags: string[][]): Record<string, string> {
	const fields = tags.find((tag) => tag[0] === 'imeta')?.slice(1) ?? [];
	return Object.fromEntries(fields.map((field) => [field.slice(0, field.indexOf(' ')), field.slice(field.indexOf(' ') + 1)]));
}

async function bytesReadBy(person: ActorCredential, address: string): Promise<Buffer> {
	const answer = await messenger.readMedia(person, address, 'bytes=0-');
	expect(answer.status).toBe(206);
	return Buffer.from(await answer.arrayBuffer());
}

function digestOf(bytes: Uint8Array): string {
	return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
}

beforeAll(async () => {
	store = Bun.serve({
		port: 0,
		hostname: '127.0.0.1',
		fetch: () => new Response(served, { status: 206, headers: { 'content-range': `bytes 0-${served.byteLength - 1}/${served.byteLength}` } })
	});
	relay = await startPinnedMessengerRelay(processes, name, publicHost);
	process.env.CHATD_BUZZ_RELAY_URL = relayURL;
	process.env.CHATD_BUZZ_RELAY_DIAL_URL = `ws://127.0.0.1:${relay.port}`;
	agent = new BuzzAdapter({ relayURL, privateKeyHex: Buffer.from(agentSecretKey).toString('hex'), botDisplayName: 'Agent' });
	await Reflect.get(agent, 'relay').connect();
	messenger = createBuzzPersonalGateway(agent, { relayURL });
	const created = await messenger.createChannel(reader, { name, visibility: 'private', memberExternalIDs: [getPublicKey(agentSecretKey)] });
	room = created.id;
}, startupMilliseconds);

afterAll(async () => {
	closeEveryPooledRelay();
	delete process.env.CHATD_BUZZ_RELAY_URL;
	delete process.env.CHATD_BUZZ_RELAY_DIAL_URL;
	store.stop(true);
	await processes.stop();
	await relay?.removeWhatItKept();
}, startupMilliseconds);

describe.each(pictures)('a %s carrying private text', (_, pictureOf) => {
	test('reaches the conversation without it when the agent sends it in a message', async () => {
		const picture = pictureOf();

		const posted = await agent.postChannelMessage(room, {
			raw: 'the picture',
			files: [{ filename: picture.filename, mimeType: picture.contentType, data: Buffer.from(picture.bytes) }]
		});

		const imeta = imetaOf(posted.raw.tags);
		const kept = await bytesReadBy(reader, imeta.url);
		expect(kept.includes(privateText)).toBe(false);
		expect({ filename: imeta.filename, contentType: imeta.m }).toEqual({ filename: picture.filename, contentType: picture.contentType });
		expect({ digest: imeta.x, size: imeta.size }).toEqual({ digest: digestOf(kept), size: String(kept.length) });
	}, conversationMilliseconds);

	test('is kept without it when the host hands it over by address', async () => {
		const picture = pictureOf();
		served = picture.bytes;

		const kept = await messenger.uploadMediaAsTheAgent({ url: `http://127.0.0.1:${store.port}/`, contentType: picture.contentType });

		const bytes = await bytesReadBy({ kind: 'buzz-secret', secret: Buffer.from(agentSecretKey).toString('hex') }, kept.address);
		expect(bytes.includes(privateText)).toBe(false);
		expect({ digest: kept.digest, sizeBytes: kept.sizeBytes, sourceDigest: kept.sourceDigest }).toEqual({
			digest: digestOf(bytes),
			sizeBytes: bytes.length,
			sourceDigest: digestOf(picture.bytes)
		});
	}, conversationMilliseconds);
});
