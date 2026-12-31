import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Subprocess } from 'bun';
import {
	addMember,
	asMember,
	controlPlane,
	provisionCompany,
	sessionForHost,
	sessionForMember,
	sessionForPlatformIdentity
} from '../../src/lib/server/control-plane';
import { transferThroughTheHost } from '../../src/lib/transfer/host-transfer';
import { newUploadPath } from '../../src/lib/file-store/address';
import { chunksOf, putInStore } from '../../src/lib/file-store/store';
import { sendings } from '../../../host/relay/file-sends';
import { sentFileReferences } from '../../../host/relay/file-transfer';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { StandInGateway } from '../support/stand-in-gateway';
import { freePort } from '../support/free-port';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const mebibyte = 1024 * 1024;
const fileBytes = 320 * mebibyte;
const boundedGrowthBytes = fileBytes * 0.75;
const rangeBytes = 6 * mebibyte;
const credentials = { projectURL, publishableKey, serviceRoleKey, signingKey };
const client = controlPlane(credentials);
const stamp = Date.now();
const relayEntry = join(import.meta.dir, '../../../host/relay/relay.ts');
const transferTimeout = 600_000;
const gateway = new StandInGateway();

type Member = { id: string; email: string; accessToken: string; workspaceHome: string; posixUser: string; circles: string[] };
type Ownership = { user: string; group: string; mode: number };

const sharedFolder = '/workspace/shared/reports';
const designCircleFolder = '/workspace/circles/design';

let companyID = '';
let hostSession = '';
let owner: Member;
let colleague: Member;
let circleMember: Member;
let directory = '';
let sourcePath = '';
let sourceDigest = '';
const mailPart = crypto.getRandomValues(new Uint8Array(50_000));
let relay: Subprocess | null = null;
const arrivalsPort = freePort();
const peakResidentBytes = { baseline: 0, peak: 0 };
let residentSampler: ReturnType<typeof setInterval> | undefined;

type Servers = { app: ReturnType<typeof Bun.serve>; chatd: ReturnType<typeof Bun.serve>; admind: ReturnType<typeof Bun.serve> };
let servers: Servers;

async function fileTheBrowserPicked(): Promise<File> {
	return new File([await Bun.file(sourcePath).arrayBuffer()], 'film.mov', { type: 'video/mp4' });
}

const chatdRangesAsked: string[] = [];
const chatdUploads: { digest: string; sizeBytes: number; actor: unknown }[] = [];
const admindAsked: { method: string; path: string; requester: string; range: string }[] = [];
const workspaceWrites: { path: string; requester: string; digest: string; sizeBytes: number }[] = [];

function chunkAt(index: number): Uint8Array<ArrayBuffer> {
	const chunk = new Uint8Array(mebibyte);
	for (let offset = 0; offset < chunk.length; offset += 1) chunk[offset] = (offset * 131 + index * 17) & 0xff;
	return chunk;
}

async function writeSourceFile(path: string): Promise<string> {
	const hasher = new Bun.CryptoHasher('sha256');
	const file = await open(path, 'w');
	for (let index = 0; index * mebibyte < fileBytes; index += 1) {
		const chunk = chunkAt(index);
		hasher.update(chunk);
		await file.write(chunk);
	}
	await file.close();
	return hasher.digest('hex');
}

function rangeOf(request: Request, sizeBytes: number, source: string): Response {
	const asked = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '');
	if (!asked) return new Response('this fake serves ranges only, as the real one is asked for', { status: 400 });
	const start = Number(asked[1]);
	const end = Math.min(Number(asked[2] || sizeBytes), sizeBytes - 1);
	if (start >= sizeBytes) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${sizeBytes}` } });
	return new Response(Bun.file(source).slice(start, end + 1), {
		status: 206,
		headers: {
			'content-range': `bytes ${start}-${end}/${sizeBytes}`,
			'content-type': 'video/mp4',
			'last-modified': new Date(Bun.file(source).lastModified).toUTCString()
		}
	});
}

async function digestOfRanges(fetchRange: (range: string) => Promise<Response>): Promise<{ digest: string; sizeBytes: number }> {
	const hasher = new Bun.CryptoHasher('sha256');
	let sizeBytes = 0;
	for (;;) {
		const response = await fetchRange(`bytes=${sizeBytes}-${sizeBytes + rangeBytes - 1}`);
		if (response.status === 416) break;
		if (response.status !== 206) throw new Error(`the store answered ${response.status} for a range`);
		const bytes = new Uint8Array(await response.arrayBuffer());
		hasher.update(bytes);
		sizeBytes += bytes.byteLength;
		const total = Number(/\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1] ?? 0);
		if (bytes.byteLength === 0 || sizeBytes >= total) break;
	}
	return { digest: hasher.digest('hex'), sizeBytes };
}

function serveApp(): ReturnType<typeof Bun.serve> {
	return Bun.serve({
		port: 0,
		hostname: '127.0.0.1',
		async fetch(request) {
			const url = new URL(request.url);
			const presented = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
			if (url.pathname === '/api/agent/host-session') return Response.json(await sessionForHost(credentials, presented));
			if (url.pathname === '/api/agent/session') {
				const asked = (await request.json()) as { kind: string; externalID: string };
				return Response.json(await sessionForPlatformIdentity(credentials, presented, asked.kind, asked.externalID));
			}
			if (url.pathname === '/api/agent/messenger-credential') {
				return Response.json({ credential: { kind: 'buzz-secret', secret: `secret-of-${url.searchParams.get('memberID')}` } });
			}
			if (url.pathname === '/api/agent/messenger-accounts-reconcile') return Response.json({ reconciled: [] });
			return new Response('not part of this test', { status: 404 });
		}
	});
}

function isActorOf(member: Member, actor: unknown): boolean {
	return (actor as { secret?: string } | null)?.secret === `secret-of-${member.id}`;
}

async function digestOfSignedSource(sourceURL: string): Promise<{ digest: string; sizeBytes: number }> {
	return digestOfRanges((range) => {
		chatdRangesAsked.push(range);
		return fetch(sourceURL, { headers: { Range: range } });
	});
}

function serveChatd(): ReturnType<typeof Bun.serve> {
	return Bun.serve({
		port: 0,
		hostname: '127.0.0.1',
		async fetch(request) {
			const capability = new URL(request.url).pathname.split('/').pop() ?? '';
			const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
			if (capability === 'person.credential.requirement') return Response.json({ credentialKind: 'buzz-secret' });
			if (capability === 'person.media.read') {
				if (String(body.mediaURL).includes('//direct.') && !isActorOf(owner, body.actor)) return Response.json({ error: 'not theirs' }, { status: 404 });
				chatdRangesAsked.push(String(body.range));
				const forged = new Request('http://chatd.test', { headers: { range: String(body.range) } });
				return rangeOf(forged, fileBytes, sourcePath);
			}
			if (capability === 'person.media.upload' || capability === 'agent.media.upload') {
				const read = await digestOfSignedSource(String(body.sourceURL));
				chatdUploads.push({ ...read, actor: body.actor });
				return Response.json({
					media: { address: `http://media.test/media/${read.digest}.mp4`, digest: read.digest, sourceDigest: read.digest, sizeBytes: read.sizeBytes, contentType: body.contentType }
				});
			}
			return Response.json({});
		}
	});
}

function ownershipOfFolders(): Map<string, Ownership> {
	const homes = [owner, colleague, circleMember].map((member): [string, Ownership] => [
		member.workspaceHome,
		{ user: member.posixUser, group: member.posixUser, mode: 0o700 }
	]);
	return new Map([
		...homes,
		[sharedFolder, { user: 'blueclaw', group: 'bc_shared', mode: 0o2755 }],
		[designCircleFolder, { user: 'blueclaw', group: 'bc_circle_design', mode: 0o2750 }]
	]);
}

function groupsOf(member: Member): string[] {
	return [member.posixUser, 'bc_shared', ...member.circles.map((circle) => `bc_circle_${circle}`)];
}

function mayEnter(member: Member, folder: Ownership | undefined): boolean {
	if (!folder) return false;
	if (member.posixUser === folder.user) return (folder.mode & 0o100) !== 0;
	if (groupsOf(member).includes(folder.group)) return (folder.mode & 0o010) !== 0;
	return (folder.mode & 0o001) !== 0;
}

function isReadableBy(requesterEmail: string, path: string): boolean {
	const member = [owner, colleague, circleMember].find((one) => one.email === requesterEmail);
	return member !== undefined && mayEnter(member, ownershipOfFolders().get(path.slice(0, path.lastIndexOf('/'))));
}

function serveAdmind(socketPath: string): ReturnType<typeof Bun.serve> {
	return Bun.serve({
		unix: socketPath,
		maxRequestBodySize: fileBytes * 2,
		async fetch(request) {
			const url = new URL(request.url);
			const requester = request.headers.get('x-internkim-requester-email') ?? '';
			const path = url.searchParams.get('path') ?? '';
			admindAsked.push({ method: request.method, path: url.pathname, requester, range: request.headers.get('range') ?? '' });
			if (path && !isReadableBy(requester, url.pathname === '/files/api/list' ? `${path}/` : path)) {
				return new Response(`actor.stat failed for ${path} as ${requester}: permission denied`, { status: 403 });
			}
			if (url.pathname === '/files/api/list') {
				return Response.json({ entries: [{ name: 'film.mov' }] });
			}
			if (url.pathname === '/files/api/download') {
				const source = join(directory, path.slice(path.lastIndexOf('/') + 1));
				if (!(await Bun.file(source).exists())) return Response.json({ error: 'no such file in the workspace' }, { status: 404 });
				return rangeOf(request, Bun.file(source).size, source);
			}
			if (url.pathname.startsWith('/mail/api/messages/')) return new Response(mailPart, { headers: { 'content-type': 'image/png' } });
			if (url.pathname === '/files/api/file' && request.method === 'PUT' && request.body) {
				const hasher = new Bun.CryptoHasher('sha256');
				let sizeBytes = 0;
				const reader = request.body.getReader();
				for (let read = await reader.read(); !read.done; read = await reader.read()) {
					hasher.update(read.value);
					sizeBytes += read.value.byteLength;
				}
				workspaceWrites.push({ path, requester, digest: hasher.digest('hex'), sizeBytes });
				return Response.json({ path, sizeBytes });
			}
			return new Response('not part of this test', { status: 404 });
		}
	});
}

async function uploadedBy(member: Member, file: Blob, contentType: string, filename?: string): Promise<string> {
	const access = { projectURL, apiKey: publishableKey, accessToken: async () => member.accessToken };
	const path = newUploadPath(companyID, member.id);
	await putInStore(access, path, { contentType, totalBytes: file.size, chunks: chunksOf(file), filename });
	return path;
}

function pathOfAddress(address: string): string {
	const path = /\/storage\/v1\/object\/(?:sign\/)?asset\/([^?]+)/.exec(address)?.[1];
	if (!path) throw new Error(`${address} is no address in the store`);
	return path;
}

function readAt(address: string): Promise<{ digest: string; sizeBytes: number }> {
	return digestOfRanges((range) => fetch(address, { headers: { Range: range } }));
}

async function memberOf(email: string, personID: string, circles: string[] = []): Promise<Member> {
	const id = await addMember(client, companyID, email);
	await client.from('member').update({ status: 'active' }).eq('id', id);
	const session = await sessionForMember(credentials, id);
	return { id, email, accessToken: session.accessToken, workspaceHome: `/workspace/private/people/${personID}`, posixUser: `bc_${personID}`, circles };
}

function residentBytesOf(processID: number): number {
	const answered = Bun.spawnSync(['ps', '-o', 'rss=', '-p', String(processID)]);
	return Number(new TextDecoder().decode(answered.stdout).trim()) * 1024;
}

async function startRelay(): Promise<void> {
	const stateDirectory = join(directory, 'relay-state');
	const started = Bun.spawn([process.execPath, 'run', relayEntry], {
		cwd: join(relayEntry, '..'),
		env: {
			...process.env,
			SUPABASE_URL: projectURL,
			SUPABASE_PUBLISHABLE_KEY: publishableKey,
			AGENT_API_KEY: hostSession,
			INTERNKIM_APP_URL: `http://127.0.0.1:${servers.app.port}`,
			MESSENGER_PLATFORM: 'buzz',
			CHATD_BASE_URL: `http://127.0.0.1:${servers.chatd.port}`,
			ADMIND_SOCKET_PATH: join(directory, 'admind.sock'),
			GATEWAY_URL: gateway.url,
			ARRIVALS_PORT: String(arrivalsPort),
			RELAY_STATE_DIR: stateDirectory,
			BLUECLAW_ACP_SOCKET_PATH: join(directory, 'no-agent.sock'),
			WORKSPACE_ROOT_PATH: directory
		},
		stdout: 'inherit',
		stderr: 'inherit'
	});
	relay = started;
	await Promise.race([gateway.computerIsConnected, failWhenItExits(started)]);
}

async function failWhenItExits(started: Subprocess): Promise<never> {
	const exitCode = await started.exited;
	throw new Error(`the relay exited with ${exitCode} before it reached the gateway`);
}

beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), 'relay-file-transfer-'));
	sourcePath = join(directory, 'film.mov');
	sourceDigest = await writeSourceFile(sourcePath);

	const company = await provisionCompany(
		client,
		{ name: 'Transfer', slug: `transfer-${stamp}`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`transfer-${stamp}-admin@example.test`
	);
	companyID = company.companyID;
	hostSession = (await claimABoxWithItsSession(credentials, companyID)).session.accessToken;
	owner = await memberOf(`transfer-owner-${stamp}@example.test`, 'person-owner', ['design']);
	colleague = await memberOf(`transfer-colleague-${stamp}@example.test`, 'person-colleague');
	circleMember = await memberOf(`transfer-circle-member-${stamp}@example.test`, 'person-circle-member', ['design']);

	servers = { app: serveApp(), chatd: serveChatd(), admind: serveAdmind(join(directory, 'admind.sock')) };
	await startRelay();
	await warmUp();
	peakResidentBytes.baseline = residentBytesOf(relay?.pid ?? 0);
	peakResidentBytes.peak = peakResidentBytes.baseline;
	residentSampler = setInterval(() => {
		peakResidentBytes.peak = Math.max(peakResidentBytes.peak, residentBytesOf(relay?.pid ?? 0));
	}, 100);
}, transferTimeout);

async function warmUp(): Promise<void> {
	const small = new Blob([chunkAt(0)]);
	const object = await uploadedBy(owner, small, 'application/octet-stream');
	await transferThroughTheHost(gateway.connectionOf(owner).call, {
		capability: 'person.files.upload',
		body: { object, directoryPath: owner.workspaceHome, filename: 'warm.bin' }
	});
	workspaceWrites.length = 0;
}

type ToolFileAnswer = {
	status: number;
	kind?: string;
	file?: string;
	transfer?: { state: string; address?: string; sizeBytes?: number; file?: { path: string; sizeBytes: number } };
};

async function handedToATool(path: string, member: Member, asked: Record<string, string>): Promise<ToolFileAnswer> {
	const response = await fetch(`http://127.0.0.1:${arrivalsPort}${path}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ requester: member.email, ...asked })
	});
	const answered = { status: response.status, ...((await response.json()) as Omit<ToolFileAnswer, 'status'>) };
	return answered.transfer?.state === 'pending' ? handedToATool(path, member, asked) : answered;
}

afterAll(async () => {
	clearInterval(residentSampler);
	relay?.kill();
	await relay?.exited;
	for (const server of Object.values(servers ?? {})) server.stop(true);
	gateway.stop();
	if (companyID) {
		const { data: objects } = await client.storage.from('asset').list(`${companyID}/file`);
		const kept = (objects ?? []).map((one) => `${companyID}/file/${one.name}`);
		for (const member of [owner, colleague, circleMember].filter(Boolean)) {
			const { data } = await client.storage.from('asset').list(`${companyID}/person/${member.id}/upload`);
			kept.push(...(data ?? []).map((one) => `${companyID}/person/${member.id}/upload/${one.name}`));
		}
		if (kept.length > 0) await client.storage.from('asset').remove(kept);
		const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
		await client.from('company').delete().eq('id', companyID);
		for (const member of members ?? []) if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
	await rm(directory, { recursive: true, force: true });
	console.log(
		`relay resident memory: ${(peakResidentBytes.baseline / mebibyte).toFixed(1)} MiB at rest, ${(peakResidentBytes.peak / mebibyte).toFixed(1)} MiB at its peak, moving ${fileBytes / mebibyte} MiB files`
	);
}, transferTimeout);

function readableCopy(result: unknown): { address: string; sizeBytes: number } {
	const copy = result as { address?: unknown; sizeBytes?: unknown };
	if (typeof copy.address !== 'string') throw new Error(`no address in ${JSON.stringify(result)}`);
	return { address: copy.address, sizeBytes: Number(copy.sizeBytes) };
}

async function pathsListedTo(member: Member, folder: string): Promise<string[]> {
	const { data, error } = await asMember(credentials, member.accessToken).storage.from('asset').list(folder, { limit: 1000 });
	if (error) throw new Error(`the store would not list ${folder} for ${member.email}: ${error.message}`);
	const listed = await Promise.all(
		data.map((entry) => (entry.id === null ? pathsListedTo(member, `${folder}/${entry.name}`) : [`${folder}/${entry.name}`]))
	);
	return listed.flat();
}

async function directMessageAttachmentOpenedBy(member: Member): Promise<string> {
	const opened = await transferThroughTheHost(gateway.connectionOf(member).call, {
		capability: 'person.media.prepare',
		body: { mediaURL: `http://direct.media.test/media/${sourceDigest}.mp4`, contentType: 'video/mp4' }
	});
	return pathOfAddress(readableCopy(opened).address);
}

async function isOpenedByExactPath(member: Member, path: string): Promise<boolean> {
	const store = asMember(credentials, member.accessToken).storage.from('asset');
	const [signed, informed] = await Promise.all([store.createSignedUrl(path, 60), store.info(path)]);
	return !signed.error || !informed.error;
}

describe('a file larger than the old frame, base64 and bucket limits, through the real relay and store', () => {
	test('a messenger attachment is copied for its reader and opens unchanged', async () => {
		const progress: number[] = [];
		const copy = readableCopy(
			await transferThroughTheHost(
				gateway.connectionOf(owner).call,
				{
					capability: 'person.media.prepare',
					body: { mediaURL: `http://media.test/media/${sourceDigest}.mp4`, contentType: 'video/mp4' }
				},
				(copied) => progress.push(copied)
			)
		);

		expect(copy.sizeBytes).toBe(fileBytes);
		expect(progress.length).toBeGreaterThan(0);
		expect(await readAt(copy.address)).toEqual({ digest: sourceDigest, sizeBytes: fileBytes });
		expect(chatdRangesAsked.every((range) => /^bytes=\d+-\d+$/.test(range))).toBe(true);
	}, transferTimeout);

	test('an attachment of a direct message is neither listed for nor opened by its exact path by a member outside the conversation', async () => {
		const path = await directMessageAttachmentOpenedBy(owner);

		expect(await pathsListedTo(colleague, companyID)).not.toContain(path);
		expect(await isOpenedByExactPath(colleague, path)).toBe(false);
	}, transferTimeout);

	test('somebody the messenger refuses is told so, and is let into no copy', async () => {
		const refused = await directMessageAttachmentOpenedBy(colleague).catch((failure: unknown) => failure);

		expect(refused).toMatchObject({ status: 404 });
		expect(await pathsListedTo(colleague, companyID)).toEqual([]);
	}, transferTimeout);

	test('an address that is no file of the messenger opens nothing, whatever digest the caller claims for it', async () => {
		const asked = transferThroughTheHost(gateway.connectionOf(colleague).call, {
			capability: 'person.media.prepare',
			body: { mediaURL: 'http://media.test/info', digest: sourceDigest, contentType: 'video/mp4' }
		});

		await expect(asked).rejects.toMatchObject({ status: 400 });
		expect(await pathsListedTo(colleague, companyID)).toEqual([]);
	}, transferTimeout);

	test('an attachment a tool opens is read as the person who asked, and refused to a colleague the messenger does not show it to', async () => {
		const path = `http://direct.media.test/media/${sourceDigest}.mp4`;
		const asked = { path, filename: '현장 영상.mp4', contentType: 'video/mp4' };

		const { transfer } = await handedToATool('/files/attachment', owner, asked);
		const address = transfer?.address ?? '';
		expect(await readAt(address)).toEqual({ digest: sourceDigest, sizeBytes: fileBytes });
		const saved = await fetch(address, { headers: { Range: 'bytes=0-0' } });
		expect(saved.headers.get('content-disposition')).toContain(encodeURIComponent('현장 영상.mp4'));

		expect(await handedToATool('/files/attachment', colleague, asked)).toMatchObject({ status: 404, kind: 'not_found', file: path });
	}, transferTimeout);

	test('the same attachment again is answered from the copy, the messenger only being asked whether they may', async () => {
		chatdRangesAsked.length = 0;
		const copy = readableCopy(
			await transferThroughTheHost(gateway.connectionOf(colleague).call, {
				capability: 'person.media.prepare',
				body: { mediaURL: `http://media.test/media/${sourceDigest}.mp4`, contentType: 'video/mp4' }
			})
		);

		expect(copy.sizeBytes).toBe(fileBytes);
		expect(chatdRangesAsked).toEqual(['bytes=0-0']);
		expect(await readAt(copy.address)).toEqual({ digest: sourceDigest, sizeBytes: fileBytes });
	}, transferTimeout);

	test('an attachment whose bytes are not the digest it was asked by is refused, and nothing is kept under that digest', async () => {
		const forged = 'f'.repeat(64);
		const failure = await transferThroughTheHost(gateway.connectionOf(colleague).call, {
			capability: 'person.media.prepare',
			body: { mediaURL: `http://media.test/media/${forged}.mp4`, contentType: 'video/mp4' }
		}).catch((thrown: unknown) => thrown);

		expect(failure).toMatchObject({ status: 422 });
		const { data } = await client.from('file').select('path').eq('digest', forged);
		expect(data).toEqual([]);
	}, transferTimeout);

	async function notesKept(sizeBytes: number, seed: number): Promise<string> {
		const bytes = new Uint8Array(sizeBytes).map((_, index) => (index * 7 + seed + stamp) % 253);
		await Bun.write(join(directory, 'notes.bin'), bytes);
		return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
	}

	async function notesOpenedBy(member: Member): Promise<{ address: string; sizeBytes: number }> {
		const call = { capability: 'person.files.download', body: { path: `${owner.workspaceHome}/notes.bin` } };
		return readableCopy(await transferThroughTheHost(gateway.connectionOf(member).call, call));
	}

	test.each([50_000, 13 * mebibyte])('a workspace file of %d bytes is read as its owner, opens unchanged, and is refused to a colleague by path and by listing', async (sizeBytes) => {
		const digest = await notesKept(sizeBytes, 1);
		admindAsked.length = 0;

		const copy = await notesOpenedBy(owner);

		const path = pathOfAddress(copy.address);
		expect(await readAt(copy.address)).toEqual({ digest, sizeBytes });
		expect(admindAsked.every((asked) => asked.requester === owner.email)).toBe(true);
		expect(await pathsListedTo(colleague, companyID)).not.toContain(path);
		expect(await isOpenedByExactPath(colleague, path)).toBe(false);
	}, transferTimeout);

	test.each([50_000, 13 * mebibyte])('a workspace file of %d bytes that changed is never answered from the copy of what it was', async (sizeBytes) => {
		await notesKept(sizeBytes, 2);
		const before = await notesOpenedBy(owner);
		const digest = await notesKept(sizeBytes, 3);

		const after = await notesOpenedBy(owner);

		expect(after.address).not.toBe(before.address);
		expect((await readAt(after.address)).digest).toBe(digest);
	}, transferTimeout);

	test('another member cannot have somebody else\'s private file copied for them', async () => {
		await notesKept(50_000, 1);
		admindAsked.length = 0;

		await expect(notesOpenedBy(colleague)).rejects.toMatchObject({ status: 403 });
		expect(admindAsked.map((asked) => [asked.path, asked.requester])).toEqual([['/files/api/download', colleague.email]]);
	}, transferTimeout);

	test('a mail attachment is opened by whose mail it is, and by nobody else by path or by listing', async () => {
		const call = { capability: 'person.mail.attachment.download', body: { mailbox: 'INBOX', messageUID: '42', partID: '2' } };

		const copy = readableCopy(await transferThroughTheHost(gateway.connectionOf(owner).call, call));

		const path = pathOfAddress(copy.address);
		expect((await readAt(copy.address)).digest).toBe(new Bun.CryptoHasher('sha256').update(mailPart).digest('hex'));
		expect(await isOpenedByExactPath(colleague, path)).toBe(false);
		expect(await pathsListedTo(colleague, companyID)).not.toContain(path);
	}, transferTimeout);

	test('a workspace file and a mail attachment asked for by a tool are answered as addresses that save under their own names', async () => {
		const digest = await notesKept(50_000, 4);

		const notes = await handedToATool('/files/download', owner, { path: `${owner.workspaceHome}/notes.bin` });
		const attachment = await handedToATool('/files/mail-attachment', owner, { mailbox: 'INBOX', messageUID: '42', partID: '2', filename: '견적서.png' });

		const [notesAddress = '', attachmentAddress = ''] = [notes.transfer?.address, attachment.transfer?.address];
		expect((await readAt(notesAddress)).digest).toBe(digest);
		expect((await readAt(attachmentAddress)).digest).toBe(new Bun.CryptoHasher('sha256').update(mailPart).digest('hex'));
		expect((await fetch(notesAddress)).headers.get('content-disposition')).toContain('notes.bin');
		expect((await fetch(attachmentAddress)).headers.get('content-disposition')).toContain(encodeURIComponent('견적서.png'));
	}, transferTimeout);

	test('a tool hands nobody a colleague\'s workspace file, and adds nothing to a colleague\'s folder', async () => {
		await notesKept(50_000, 5);
		workspaceWrites.length = 0;
		const notes = `${owner.workspaceHome}/notes.bin`;
		const object = await uploadedBy(colleague, new Blob([chunkAt(2)]), 'application/octet-stream', 'planted.bin');

		const read = await handedToATool('/files/download', colleague, { path: notes });
		const planted = await handedToATool('/files/workspace', colleague, { path: object, directoryPath: owner.workspaceHome });
		const copied = await handedToATool('/files/workspace', colleague, { path: notes, directoryPath: colleague.workspaceHome });

		expect(read).toMatchObject({ status: 403, kind: 'not_allowed', file: notes });
		expect(planted).toMatchObject({ status: 403, kind: 'not_allowed', file: object });
		expect(copied).toMatchObject({ status: 403, kind: 'not_allowed', file: notes });
		expect(workspaceWrites).toEqual([]);
	}, transferTimeout);

	test('a file sent with a message goes from the browser to the store, then on to the messenger, unchanged', async () => {
		chatdUploads.length = 0;
		const object = await uploadedBy(owner, await fileTheBrowserPicked(), 'video/mp4');
		const result = (await transferThroughTheHost(gateway.connectionOf(owner).call, {
			capability: 'person.media.upload',
			body: { object, filename: 'film.mov', contentType: 'video/mp4' }
		})) as { attachment: { address: string; digest: string; sizeBytes: number; filename: string } };

		expect(result.attachment).toEqual({
			filename: 'film.mov',
			contentType: 'video/mp4',
			address: `http://media.test/media/${sourceDigest}.mp4`,
			digest: sourceDigest,
			sizeBytes: fileBytes
		} as never);
		expect(chatdUploads).toEqual([{ digest: sourceDigest, sizeBytes: fileBytes, actor: { kind: 'buzz-secret', secret: `secret-of-${owner.id}` } }]);
		const { data } = await client.storage.from('asset').list(object.slice(0, object.lastIndexOf('/')));
		expect(data ?? []).toEqual([]);
	}, transferTimeout);

	test('a file added on the Files screen lands in the owner\'s workspace, written as the owner, unchanged', async () => {
		const object = await uploadedBy(owner, await fileTheBrowserPicked(), 'video/mp4');
		const result = (await transferThroughTheHost(gateway.connectionOf(owner).call, {
			capability: 'person.files.upload',
			body: { object, directoryPath: owner.workspaceHome, filename: '../film.mov' }
		})) as { file: { path: string; sizeBytes: number } };

		expect(result.file).toEqual({ path: `${owner.workspaceHome}/film (2).mov`, sizeBytes: fileBytes });
		expect(workspaceWrites).toEqual([
			{ path: `${owner.workspaceHome}/film (2).mov`, requester: owner.email, digest: sourceDigest, sizeBytes: fileBytes }
		]);
	}, transferTimeout);

	test('an upload a tool adds to a folder lands there unchanged, written as the owner', async () => {
		const notes = chunkAt(3);
		const object = await uploadedBy(owner, new Blob([notes]), 'application/octet-stream', '../film.mov');
		workspaceWrites.length = 0;

		const added = await handedToATool('/files/workspace', owner, { path: object, directoryPath: owner.workspaceHome });

		const path = `${owner.workspaceHome}/film (2).mov`;
		const digest = new Bun.CryptoHasher('sha256').update(notes).digest('hex');
		expect(added.transfer?.file).toEqual({ path, sizeBytes: notes.byteLength });
		expect(workspaceWrites).toEqual([{ path, requester: owner.email, digest, sizeBytes: notes.byteLength }]);
	}, transferTimeout);

	test('an upload another member put in the store cannot be taken by somebody else', async () => {
		const object = await uploadedBy(owner, new Blob([chunkAt(1)]), 'application/octet-stream');
		workspaceWrites.length = 0;

		const intoTheirWorkspace = await transferThroughTheHost(gateway.connectionOf(colleague).call, {
			capability: 'person.files.upload',
			body: { object, directoryPath: colleague.workspaceHome, filename: 'taken.bin' }
		}).catch((thrown: unknown) => thrown);
		const intoTheMessenger = await transferThroughTheHost(gateway.connectionOf(colleague).call, {
			capability: 'person.media.upload',
			body: { object, filename: 'taken.bin', contentType: 'application/octet-stream' }
		}).catch((thrown: unknown) => thrown);

		const byATool = await handedToATool('/files/workspace', colleague, { path: object, directoryPath: colleague.workspaceHome });

		expect(intoTheirWorkspace).toMatchObject({ status: 404 });
		expect(byATool).toMatchObject({ status: 404, kind: 'upload_gone', file: object });
		expect(intoTheMessenger).toMatchObject({ status: 404 });
		expect(workspaceWrites).toEqual([]);
	}, transferTimeout);

	test('the relay never held a file: its memory stayed well under one file however many it moved', () => {
		const growthBytes = peakResidentBytes.peak - peakResidentBytes.baseline;
		console.log(`the relay grew by ${(growthBytes / mebibyte).toFixed(1)} MiB at its peak moving ${fileBytes / mebibyte} MiB four ways`);
		expect(growthBytes).toBeLessThan(boundedGrowthBytes);
	});
});

describe('a file sent is named by its path and read as the person sending it, through the real relay and store', () => {
	const reportName = '분기 보고서.pdf';
	const report = crypto.getRandomValues(new Uint8Array(50_000));
	const sendingPaths = ['/files/read', '/files/open', '/files/messenger'] as const;
	type SendingPath = (typeof sendingPaths)[number];
	type Reference = keyof typeof sentFileReferences;
	type Answer = { status: number; kind?: string; file?: string; error?: string; digest?: string };
	const digestOf = (bytes: Uint8Array) => new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

	beforeAll(async () => {
		await Bun.write(join(directory, reportName), report);
	});

	const foldersReadByTheirGroup = [
		{ folder: sharedFolder, kind: 'shared', readerIs: 'the owner, a member of the circle', reader: () => owner, isReadable: true },
		{ folder: sharedFolder, kind: 'shared', readerIs: 'another member of the circle', reader: () => circleMember, isReadable: true },
		{ folder: sharedFolder, kind: 'shared', readerIs: 'a colleague outside the circle', reader: () => colleague, isReadable: true },
		{ folder: designCircleFolder, kind: 'circle', readerIs: 'the owner, a member of the circle', reader: () => owner, isReadable: true },
		{ folder: designCircleFolder, kind: 'circle', readerIs: 'another member of the circle', reader: () => circleMember, isReadable: true },
		{ folder: designCircleFolder, kind: 'circle', readerIs: 'a colleague outside the circle', reader: () => colleague, isReadable: false }
	];

	const referenceOfMember: Record<Reference, (member: Member) => Promise<string>> = {
		workspace: async (member) => `${member.workspaceHome}/${reportName}`,
		upload: (member) => uploadedBy(member, new Blob([report]), 'application/pdf', reportName)
	};

	async function digestSent(sending: SendingPath, response: Response): Promise<string | undefined> {
		if (sending === '/files/read') return digestOf(new Uint8Array(await response.arrayBuffer()));
		const answered = (await response.json()) as { file?: { address: string }; attachment?: { digest: string } };
		if (answered.file) return digestOf(new Uint8Array(await (await fetch(answered.file.address)).arrayBuffer()));
		return answered.attachment?.digest;
	}

	async function sent(sending: SendingPath, member: Member, path: string, largestBytes?: number): Promise<Answer> {
		const response = await fetch(`http://127.0.0.1:${arrivalsPort}${sending}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ requester: member.email, path, largestBytes })
		});
		if (response.status !== 200) return { status: response.status, ...((await response.json()) as Omit<Answer, 'status'>) };
		return { status: 200, digest: await digestSent(sending, response) };
	}

	test('the table covers every way the computer sends a file and every reference that names one', () => {
		expect(Object.keys(sendings).sort()).toEqual([...sendingPaths].sort());
		expect(Object.keys(referenceOfMember).sort()).toEqual(Object.keys(sentFileReferences).sort());
	});

	for (const sending of sendingPaths) {
		for (const reference of Object.keys(referenceOfMember) as Reference[]) {
			test(`${sending} sends the sender's own ${reference} file, read as them`, async () => {
				const answer = await sent(sending, owner, await referenceOfMember[reference](owner));

				expect(answer).toEqual({ status: 200, digest: digestOf(report) });
			}, transferTimeout);

			test(`${sending} refuses a colleague naming the owner's ${reference} file, before any bytes move`, async () => {
				const path = await referenceOfMember[reference](owner);
				const uploadsBefore = chatdUploads.length;

				const answer = await sent(sending, colleague, path);

				expect(answer).toMatchObject(reference === 'workspace' ? { status: 403, kind: 'not_allowed', file: path } : { status: 404, kind: 'upload_gone', file: path });
				expect(chatdUploads.length).toBe(uploadsBefore);
			}, transferTimeout);
		}

		for (const { folder, kind, readerIs, reader } of foldersReadByTheirGroup.filter((row) => row.isReadable)) {
			test(`${sending} sends a ${kind} file to ${readerIs}, read as them`, async () => {
				expect(await sent(sending, reader(), `${folder}/${reportName}`)).toEqual({ status: 200, digest: digestOf(report) });
			}, transferTimeout);
		}

		for (const { folder, kind, readerIs, reader } of foldersReadByTheirGroup.filter((row) => !row.isReadable)) {
			test(`${sending} refuses a ${kind} file to ${readerIs}, before any bytes move`, async () => {
				const path = `${folder}/${reportName}`;
				const uploadsBefore = chatdUploads.length;

				expect(await sent(sending, reader(), path)).toMatchObject({ status: 403, kind: 'not_allowed', file: path });
				expect(chatdUploads.length).toBe(uploadsBefore);
			}, transferTimeout);
		}

		test(`${sending} refuses a workspace file that is not there as not found`, async () => {
			const path = `${owner.workspaceHome}/not-there.pdf`;

			expect(await sent(sending, owner, path)).toMatchObject({ status: 404, kind: 'not_found', file: path });
		}, transferTimeout);

		test(`${sending} refuses an upload removed before it was sent as gone, naming it`, async () => {
			const path = await referenceOfMember.upload(owner);
			await client.storage.from('asset').remove([path]);

			expect(await sent(sending, owner, path)).toMatchObject({ status: 404, kind: 'upload_gone', file: path, error: expect.stringContaining('attach it again') });
		}, transferTimeout);

		test(`${sending} sends the bytes on disk when it sends, not when the file was named`, async () => {
			const path = `${owner.workspaceHome}/changing.txt`;
			await Bun.write(join(directory, 'changing.txt'), 'the draft');
			await Bun.write(join(directory, 'changing.txt'), 'the final version');

			expect(await sent(sending, owner, path)).toEqual({ status: 200, digest: digestOf(new TextEncoder().encode('the final version')) });
		}, transferTimeout);
	}

	test('mail refuses a file larger than one mail carries before reading it', async () => {
		const path = await referenceOfMember.workspace(owner);
		const reads = admindAsked.length;

		expect(await sent('/files/read', owner, path, report.byteLength - 1)).toMatchObject({ status: 413, kind: 'too_large', file: path });
		expect(admindAsked.slice(reads).map((asked) => asked.range)).toEqual(['bytes=0-0']);
	}, transferTimeout);
});
