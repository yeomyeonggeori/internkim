import { afterAll, beforeAll, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AbstractRelay } from 'nostr-tools/abstract-relay';
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent, type EventTemplate } from 'nostr-tools/pure';
import { asMember, controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { connectToGateway, type GatewayConnection } from '../../../host/relay/gateway-socket';
import type { Dispatch } from '../../../host/relay/forward';
import { MessengerRelay } from '../../../host/relay/messenger-calls';
import { MessengerCopies } from '../../../host/relay/messenger-copies';
import { fileRecordOf } from '../../../host/relay/file-record';
import { Transfers } from '../../../host/relay/transfers';
import type { RangedSource } from '../../../host/relay/transfer-store';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { freePort, LocalProcesses, startPinnedMessengerRelay, type PinnedMessengerRelay } from '../support/pinned-messenger-relay';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const gatewayDirectory = join(repositoryRoot, 'workers/connection-gateway');
const startupMilliseconds = 120_000;
const credentials = { projectURL, publishableKey, serviceRoleKey, signingKey };
const client = controlPlane(credentials);
const stamp = Date.now();
const slug = `gateway-app-${stamp}`;
const publicHost = `${slug}.example.test`;
const processes = new LocalProcesses();
const workDirectory = processes.directory;

let companyID = '';
let hostAccountID = '';
let gatewayPort = 0;
let relayPort = 0;
let messengerRelay: PinnedMessengerRelay | null = null;
let host: GatewayConnection | null = null;
const keysTheCompanyHolds = new Map<string, Uint8Array>();

async function startTheGateway(): Promise<void> {
	gatewayPort = freePort();
	const configuration = {
		...JSON.parse(await Bun.file(join(gatewayDirectory, 'wrangler.jsonc')).text()),
		main: join(gatewayDirectory, 'src/index.ts'),
		vars: { SUPABASE_URL: projectURL, SUPABASE_PUBLISHABLE_KEY: publishableKey }
	};
	const configurationPath = join(workDirectory, 'gateway.jsonc');
	writeFileSync(configurationPath, JSON.stringify(configuration));
	const gateway = processes.spawn(
		'gateway',
		[
			'bunx', 'wrangler', 'dev', '--local', '--port', String(gatewayPort), '--inspector-port', '0',
			'--persist-to', join(workDirectory, 'gateway-state'), '--config', configurationPath
		],
		{ cwd: join(repositoryRoot, 'web') }
	);
	await processes.untilAnswered('gateway', async () => (await fetch(`http://127.0.0.1:${gatewayPort}/missing`)).status === 404, gateway);
}

async function connectTheHost(): Promise<void> {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Gateway App Company', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	const { session } = await claimABoxWithItsSession(credentials, companyID);
	const hostAccess = { projectURL, apiKey: publishableKey, accessToken: async () => session.accessToken };
	const copies = new MessengerCopies({
		companyID,
		access: hostAccess,
		transfers: new Transfers(() => undefined),
		record: fileRecordOf(asMember(credentials, session.accessToken)),
		report: (line) => writeFileSync(join(workDirectory, 'host.log'), `${line}\n`, { flag: 'a' })
	});
	const messenger = new MessengerRelay(`http://127.0.0.1:${relayPort}`, {
		companyID,
		access: hostAccess,
		copies,
		readerOf: async (requesterKey, mediaURL) => readerAs(requesterKey, mediaURL)
	});
	const dispatch = { serveMessenger: (capability: string, body: Record<string, unknown>) => messenger.serve(capability, body) };
	host = connectToGateway({
		gatewayURL: `ws://127.0.0.1:${gatewayPort}`,
		companyID,
		hostAccessToken: async () => session.accessToken,
		dispatch: dispatch as unknown as Dispatch,
		messengerRelayURL: `ws://127.0.0.1:${relayPort}`,
		report: (line) => writeFileSync(join(workDirectory, 'host.log'), `${line}\n`, { flag: 'a' })
	});
	const users = await client.auth.admin.listUsers({ perPage: 1000 });
	hostAccountID = users.data.users.find((user) => user.email?.startsWith(`host.${companyID}@`))?.id ?? '';
}

function dialledThroughTheGateway(port: () => number): typeof WebSocket {
	return class extends WebSocket {
		constructor(address: string | URL) {
			const dialled = new URL(address);
			const through = `ws://127.0.0.1:${port()}${dialled.pathname}${dialled.search}`;
			super(through, { headers: { Host: dialled.host } } as unknown as string[]);
		}
	};
}

async function appConnectedAs(secretKey: Uint8Array, port: () => number): Promise<AbstractRelay> {
	const relay = new AbstractRelay(`wss://${publicHost}`, { verifyEvent, websocketImplementation: dialledThroughTheGateway(port) });
	const sign = async (template: EventTemplate) => finalizeEvent(template, secretKey);
	const challenged = Promise.withResolvers<void>();
	relay.onauth = async (template: EventTemplate) => {
		challenged.resolve();
		return sign(template);
	};
	await relay.connect();
	await challenged.promise;
	await relay.auth(sign);
	return relay;
}

beforeAll(async () => {
	messengerRelay = await startPinnedMessengerRelay(processes, slug, publicHost);
	relayPort = messengerRelay.port;
	await startTheGateway();
	await connectTheHost();
	for (let attempt = 0; attempt < 100; attempt += 1) {
		const probe = await fetch(`http://127.0.0.1:${gatewayPort}/info`, { headers: { Host: publicHost } });
		if (probe.ok) return;
		await Bun.sleep(100);
	}
	throw new Error(`the host never connected to the gateway; see ${workDirectory}`);
}, startupMilliseconds);

afterAll(async () => {
	host?.close();
	await processes.stop();
	if (companyID) {
		const kept = await client.storage.from('asset').list(`${companyID}/file`);
		const keptPaths = (kept.data ?? []).map((object) => `${companyID}/file/${object.name}`);
		if (keptPaths.length > 0) await client.storage.from('asset').remove(keptPaths);
		await client.from('company').delete().eq('id', companyID);
	}
	if (hostAccountID) await client.auth.admin.deleteUser(hostAccountID);
	await messengerRelay?.removeWhatItKept();
}, startupMilliseconds);

test('the relay information document answers through the gateway, from the relay on the host', async () => {
	const answered = await fetch(`http://127.0.0.1:${gatewayPort}/`, {
		headers: { Host: publicHost, Accept: 'application/nostr+json' }
	});
	expect(answered.status).toBe(200);
	const document = (await answered.json()) as { name?: unknown };
	expect(typeof document.name).toBe('string');
});

test('an app authenticates with NIP-42, publishes, and another app receives it, all through the gateway', async () => {
	const sender = generateSecretKey();
	const reader = generateSecretKey();
	const sending = await appConnectedAs(sender, () => gatewayPort);
	const reading = await appConnectedAs(reader, () => gatewayPort);

	const note = finalizeEvent({ kind: 1, created_at: Math.floor(Date.now() / 1000), tags: [], content: `through the gateway ${stamp}` }, sender);
	const received = new Promise<string>((settle, refuse) => {
		const timer = setTimeout(() => refuse(new Error('the reader never received the note')), 10_000);
		reading.subscribe([{ ids: [note.id] }], {
			onevent: (event) => {
				clearTimeout(timer);
				settle(event.content);
			}
		});
	});
	await Bun.sleep(200);
	await sending.publish(note);
	expect(await received).toBe(`through the gateway ${stamp}`);
	expect(getPublicKey(sender)).toBe(note.pubkey);
	sending.close();
	reading.close();
}, 30_000);

function rawAppSocket(): WebSocket {
	const ThroughTheGateway = dialledThroughTheGateway(() => gatewayPort);
	const socket = new ThroughTheGateway(`wss://${publicHost}/`);
	return socket;
}

function closeCodeOf(socket: WebSocket): Promise<number> {
	return new Promise((settle) => socket.addEventListener('close', (closed) => settle(closed.code)));
}

function opened(socket: WebSocket): Promise<void> {
	return new Promise((settle) => socket.addEventListener('open', () => settle()));
}

test('a frame over 512 KiB is refused by the gateway, which closes the app as too big', async () => {
	const socket = rawAppSocket();
	const closed = closeCodeOf(socket);
	await opened(socket);
	socket.send(JSON.stringify(['EVENT', { content: 'x'.repeat(512 * 1024) }]));
	expect(await closed).toBe(1009);
}, 30_000);

test('the added round trip of a REQ through the gateway, against the same REQ on loopback', async () => {
	const secretKey = generateSecretKey();
	const throughTheGateway = await appConnectedAs(secretKey, () => gatewayPort);
	const onLoopback = await appConnectedAs(secretKey, () => relayPort);

	const gatewayMilliseconds = await medianRoundTrip(throughTheGateway);
	const loopbackMilliseconds = await medianRoundTrip(onLoopback);
	console.log(
		`REQ→EOSE median over 40: ${gatewayMilliseconds.toFixed(2)} ms through the gateway, ` +
			`${loopbackMilliseconds.toFixed(2)} ms on loopback, ${(gatewayMilliseconds - loopbackMilliseconds).toFixed(2)} ms added`
	);
	expect(gatewayMilliseconds).toBeGreaterThan(0);
	throughTheGateway.close();
	onLoopback.close();
}, 60_000);

const onePixelPNG = Uint8Array.from(
	atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
	(character) => character.charCodeAt(0)
);

function blossomAuthorization(secretKey: Uint8Array, tags: string[][], content: string): string {
	const nowSeconds = Math.floor(Date.now() / 1000);
	const event = finalizeEvent(
		{ kind: 24242, created_at: nowSeconds, content, tags: [...tags, ['expiration', String(nowSeconds + 300)]] },
		secretKey
	);
	return `Nostr ${btoa(JSON.stringify(event))}`;
}

function readerAs(requesterKey: string, mediaURL: string): RangedSource | null {
	const secretKey = keysTheCompanyHolds.get(requesterKey);
	if (!secretKey) return null;
	return async (range) => {
		const path = new URL(mediaURL).pathname;
		return fetch(`http://127.0.0.1:${relayPort}${path}`, {
			headers: { Host: publicHost, Range: range, Authorization: blossomAuthorization(secretKey, [['t', 'get'], ['server', `https://${publicHost}`]], 'get') }
		});
	};
}

async function pathKeptFor(digest: string): Promise<string> {
	const { data } = await client.from('file').select('path').eq('company_id', companyID).eq('digest', digest).maybeSingle<{ path: string }>();
	return data?.path ?? '';
}

async function copyKeptOf(digest: string): Promise<Uint8Array | null> {
	const path = await pathKeptFor(digest);
	const kept = path ? await client.storage.from('asset').download(path) : null;
	return kept?.data ? new Uint8Array(await kept.data.arrayBuffer()) : null;
}

test('an app uploads a picture and reads it back with the range and length it asks for, and no other app reads it', async () => {
	const secretKey = generateSecretKey();
	const digest = new Bun.CryptoHasher('sha256').update(onePixelPNG).digest('hex');
	const uploaded = await fetch(`http://127.0.0.1:${gatewayPort}/upload`, {
		method: 'PUT',
		headers: {
			Host: publicHost,
			Authorization: blossomAuthorization(secretKey, [['t', 'upload'], ['x', digest]], 'upload'),
			'Content-Type': 'image/png',
			'X-SHA-256': digest
		},
		body: onePixelPNG
	});
	const uploadAnswer = await uploaded.text();
	expect(uploaded.status, uploadAnswer).toBe(200);
	const descriptor = JSON.parse(uploadAnswer) as { url: string; sha256: string };
	expect(descriptor.url.startsWith(`https://${publicHost}/media/`)).toBe(true);
	expect(await copyKeptOf(descriptor.sha256)).toEqual(onePixelPNG);

	const blobPath = new URL(descriptor.url).pathname;
	const readToken = blossomAuthorization(secretKey, [['t', 'get'], ['server', `https://${publicHost}`]], 'get');
	const whole = await fetch(`http://127.0.0.1:${gatewayPort}${blobPath}`, {
		headers: { Host: publicHost, Authorization: readToken }
	});
	expect(whole.status).toBe(200);
	expect(whole.headers.get('content-type')).toBe('image/png');
	expect(whole.headers.get('content-length')).toBe(String(onePixelPNG.byteLength));
	const wholeBytes = new Uint8Array(await whole.arrayBuffer());
	expect(new Bun.CryptoHasher('sha256').update(wholeBytes).digest('hex')).toBe(descriptor.sha256);

	const part = await fetch(`http://127.0.0.1:${gatewayPort}${blobPath}`, {
		headers: { Host: publicHost, Authorization: readToken, Range: 'bytes=0-7' }
	});
	expect(part.status).toBe(206);
	expect(part.headers.get('content-range')).toBe(`bytes 0-7/${onePixelPNG.byteLength}`);
	expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([...wholeBytes.slice(0, 8)]);

	const looked = await fetch(`http://127.0.0.1:${gatewayPort}${blobPath}`, {
		method: 'HEAD',
		headers: { Host: publicHost, Authorization: readToken }
	});
	expect(looked.status).toBe(200);
	expect(looked.headers.get('content-length')).toBe(String(onePixelPNG.byteLength));

	const somebodyElse = blossomAuthorization(generateSecretKey(), [['t', 'get'], ['server', `https://${publicHost}`]], 'get');
	for (const authorization of ['', somebodyElse]) {
		const refused = await fetch(`http://127.0.0.1:${gatewayPort}${blobPath}`, { headers: { Host: publicHost, Authorization: authorization } });
		expect(refused.status).toBeGreaterThanOrEqual(400);
		expect(new Uint8Array(await refused.arrayBuffer())).not.toEqual(onePixelPNG);
	}
}, 60_000);

test('a file larger than two transfer chunks and any answer the host may send moves both ways intact', async () => {
	const secretKey = generateSecretKey();
	const file = Uint8Array.from({ length: 13 * 1024 * 1024 + 5 }, (_, index) => (index * 31 + 7) % 251);
	const digest = new Bun.CryptoHasher('sha256').update(file).digest('hex');
	const uploaded = await fetch(`http://127.0.0.1:${gatewayPort}/upload`, {
		method: 'PUT',
		headers: {
			Host: publicHost,
			Authorization: blossomAuthorization(secretKey, [['t', 'upload'], ['x', digest]], 'upload'),
			'Content-Type': 'application/octet-stream',
			'X-SHA-256': digest
		},
		body: file
	});
	const uploadAnswer = await uploaded.text();
	expect(uploaded.status, uploadAnswer).toBe(200);
	const descriptor = JSON.parse(uploadAnswer) as { url: string; sha256: string };
	expect(descriptor.sha256).toBe(digest);

	const readToken = blossomAuthorization(secretKey, [['t', 'get'], ['server', `https://${publicHost}`]], 'get');
	const read = await fetch(`http://127.0.0.1:${gatewayPort}${new URL(descriptor.url).pathname}`, {
		headers: { Host: publicHost, Authorization: readToken }
	});
	expect(read.status).toBe(200);
	expect(read.headers.get('content-length')).toBe(String(file.byteLength));
	const readBytes = new Uint8Array(await read.arrayBuffer());
	expect(readBytes.byteLength).toBe(file.byteLength);
	expect(new Bun.CryptoHasher('sha256').update(readBytes).digest('hex')).toBe(digest);
}, 120_000);

test('a file the company keeps no copy of is copied while the app waits, and the next read is served from that copy', async () => {
	const secretKey = generateSecretKey();
	keysTheCompanyHolds.set(getPublicKey(secretKey), secretKey);
	const file = Uint8Array.from({ length: 3 * 1024 * 1024 + 11 }, (_, index) => (index * 17 + 3) % 251);
	const digest = new Bun.CryptoHasher('sha256').update(file).digest('hex');
	const uploadedPastTheGateway = await fetch(`http://127.0.0.1:${relayPort}/upload`, {
		method: 'PUT',
		headers: {
			Host: publicHost,
			Authorization: blossomAuthorization(secretKey, [['t', 'upload'], ['x', digest]], 'upload'),
			'Content-Type': 'application/octet-stream',
			'X-SHA-256': digest
		},
		body: file
	});
	expect(uploadedPastTheGateway.status, await uploadedPastTheGateway.text()).toBe(200);
	expect(await copyKeptOf(digest)).toBeNull();

	const blobPath = `/media/${digest}`;
	const readToken = blossomAuthorization(secretKey, [['t', 'get'], ['server', `https://${publicHost}`]], 'get');
	const first = await fetch(`http://127.0.0.1:${gatewayPort}${blobPath}`, { headers: { Host: publicHost, Authorization: readToken } });
	expect(first.status).toBe(200);
	expect(new Uint8Array(await first.arrayBuffer())).toEqual(file);
	expect(await copyKeptOf(digest)).toEqual(file);

	const marked = file.toReversed();
	const remarked = await client.storage.from('asset').update(await pathKeptFor(digest), marked, { contentType: 'application/octet-stream' });
	expect(remarked.error).toBeNull();
	const fromTheCopy = await fetch(`http://127.0.0.1:${gatewayPort}${blobPath}`, {
		headers: { Host: publicHost, Authorization: readToken, Range: 'bytes=100-199' }
	});
	expect(fromTheCopy.status).toBe(206);
	expect(fromTheCopy.headers.get('content-range')).toBe(`bytes 100-199/${file.byteLength}`);
	expect(new Uint8Array(await fromTheCopy.arrayBuffer())).toEqual(marked.slice(100, 200));

	const refused = await fetch(`http://127.0.0.1:${gatewayPort}${blobPath}`, { headers: { Host: publicHost } });
	expect(refused.status).toBeGreaterThanOrEqual(400);
	expect((await refused.arrayBuffer()).byteLength).toBe(0);
}, 120_000);

async function medianRoundTrip(relay: AbstractRelay): Promise<number> {
	const samples: number[] = [];
	for (let round = 0; round < 40; round += 1) {
		const began = performance.now();
		await new Promise<void>((settle) => {
			const subscription = relay.subscribe([{ ids: ['0'.repeat(64)] }], {
				oneose: () => {
					subscription.close();
					settle();
				}
			});
		});
		samples.push(performance.now() - began);
	}
	samples.sort((first, second) => first - second);
	return samples[Math.floor(samples.length / 2)] ?? 0;
}

test('an owner deletes an archived channel in one request, and the relay never restores it', async () => {
	const owner = generateSecretKey();
	const owning = await appConnectedAs(owner, () => gatewayPort);
	const channelID = crypto.randomUUID();
	const publish = (kind: number, tags: string[][]) =>
		owning.publish(finalizeEvent({ kind, created_at: Math.floor(Date.now() / 1000), tags, content: '' }, owner));

	await publish(9007, [
		['h', channelID],
		['name', `archived then deleted ${stamp}`],
		['visibility', 'open'],
		['channel_type', 'stream']
	]);
	await publish(9002, [
		['h', channelID],
		['archived', 'true']
	]);
	await publish(9008, [['h', channelID]]);
	owning.close();

	const relayRecord = new SQL(messengerRelay?.databaseURL ?? '');
	const channels = await relayRecord`
		select archived_at is not null as "isArchived", deleted_at is not null as "isDeleted"
		from channels where id = ${channelID}::uuid`;
	await relayRecord.close();
	expect(channels).toEqual([{ isArchived: true, isDeleted: true }]);
}, 30_000);

test('when the company computer drops, the app is closed as a restart and may dial again', async () => {
	const socket = rawAppSocket();
	const closed = closeCodeOf(socket);
	await opened(socket);
	host?.close();
	host = null;
	expect(await closed).toBe(1012);
	const refused = await fetch(`http://127.0.0.1:${gatewayPort}/info`, { headers: { Host: publicHost } });
	expect(refused.status).toBe(503);
}, 30_000);
