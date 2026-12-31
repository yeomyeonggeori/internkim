import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import {
	keepWorkspaceFileInTheMessenger,
	prepareMailAttachment,
	prepareMedia,
	prepareWorkspaceFile,
	numberedUnlessFree,
	takeUploadIntoMessenger,
	takeFileIntoWorkspace,
	takeUploadIntoWorkspace,
	type FileTransferDependencies
} from './file-transfer';
import { FileCopies } from './file-copies';
import { lenderAt, servedLentSource, serveFileSending } from './file-sends';
import { serveToolFile } from './tool-files';
import type { RangedSource } from './transfer-store';
import { fileRecordInMemory } from './file-record-in-memory';
import { uploadChunkBytes } from '../../web/src/lib/file-store/store';
import { HeldAsks } from './held-asks';

const realFetch = globalThis.fetch;
const projectURL = 'https://company.supabase.test';
const companyID = '43000000-0000-0000-0000-0000000000a0';
const actor = { kind: 'buzz-secret', secret: 'a-held-secret' };
const digest = 'c'.repeat(64);
const lentSources = new Map<string, RangedSource>();

afterEach(() => {
	globalThis.fetch = realFetch;
	setSystemTime();
});

function dependencies(overrides: Partial<FileTransferDependencies> = {}) {
	const access = { projectURL, apiKey: 'publishable', accessToken: async () => 'token' };
	const record = fileRecordInMemory(() => 12);
	const neverAsked = async (): Promise<never> => {
		throw new Error('nothing should have been read');
	};
	const values: FileTransferDependencies = {
		companyID,
		hostAccess: access,
		memberAccess: () => access,
		asks: new HeldAsks(),
		copies: new FileCopies({ companyID, access, record, report: () => undefined }),
		digestsRead: new Map(),
		readMediaRange: neverAsked,
		messengerCredentialOfRequester: neverAsked,
		uploadMedia: neverAsked,
		lendToTheMessenger: lenderAt('http://127.0.0.1:18091', lentSources),
		listWorkspaceDirectory: async () => ({ status: 200, body: { entries: [] } }),
		readWorkspaceRange: neverAsked,
		readMailAttachment: neverAsked,
		writeWorkspaceFile: neverAsked,
		report: () => undefined,
		...overrides
	};
	return { values, record };
}

type StoreCall = { method: string; url: string; body?: string };

function storeTakingUploads(filename?: string): StoreCall[] {
	const calls: StoreCall[] = [];
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const method = init?.method ?? 'GET';
		calls.push({ method, url, body: typeof init?.body === 'string' ? init.body : undefined });
		if (method === 'POST' && url.includes(`/storage/v1/object/asset/${companyID}/`)) return Response.json({});
		if (url.endsWith('/storage/v1/upload/resumable')) {
			return new Response(null, { status: 201, headers: { location: `${projectURL}/storage/v1/upload/resumable/upload-1` } });
		}
		if (method === 'PATCH') return new Response(null, { status: 204 });
		const signed = url.split('/storage/v1/object/sign/asset/')[1];
		if (signed !== undefined) return Response.json({ signedURL: `/object/sign/asset/${signed}?token=t` });
		if (method === 'DELETE' || /\/object\/(move|copy)$/.test(url)) return Response.json([]);
		if (url.includes('/storage/v1/object/info/') && url.includes('/upload/')) return Response.json({ size: 12, metadata: { filename } });
		return new Response('unexpected', { status: 599 });
	}) as typeof fetch;
	return calls;
}

function workspaceHolding(bytes: string): { asked: { requester: string; path: string }[]; read: FileTransferDependencies['readWorkspaceRange'] } {
	const asked: { requester: string; path: string }[] = [];
	return {
		asked,
		read: async (requester, path) => {
			asked.push({ requester, path });
			return new Response(bytes, {
				status: 206,
				headers: { 'content-range': `bytes 0-${bytes.length - 1}/${bytes.length}`, 'content-length': String(bytes.length) }
			});
		}
	};
}

const agentDeck = {
	filename: '분기 보고.pdf',
	workspacePath: '/workspace/private/people/person-1/분기 보고.pdf',
	contentType: 'application/pdf'
};

function mediaKept(name: string, contentType: string, sourceDigest = name.split('.')[0] ?? '') {
	return {
		status: 200,
		body: { media: { address: `http://127.0.0.1:3000/media/${name}`, digest: name.split('.')[0], sourceDigest, sizeBytes: 8, contentType } }
	};
}

function uploadsIn(calls: StoreCall[]): number {
	return calls.filter((call) => call.method === 'POST' && /\/upload\/resumable$|\/object\/asset\/./.test(call.url)).length;
}

function digestOf(bytes: Uint8Array): string {
	return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
}

function rangeOf(bytes: Uint8Array<ArrayBuffer>, range: string, headers: Record<string, string> = {}): Response {
	const [first = 0, last] = range.replace('bytes=', '').split('-').filter(Boolean).map(Number);
	if (first >= bytes.byteLength) return new Response(null, { status: 416 });
	const end = Math.min(last ?? bytes.byteLength, bytes.byteLength - 1);
	return new Response(bytes.slice(first, end + 1), { status: 206, headers: { 'content-range': `bytes ${first}-${end}/${bytes.byteLength}`, ...headers } });
}

function bytesOfSize(sizeBytes: number, seed = 0): Uint8Array<ArrayBuffer> {
	return new Uint8Array(sizeBytes).map((_, index) => (index * 31 + seed) % 251);
}

const filePath = `${companyID}/file/43000000-0000-4000-8000-000000000001`;

function messengerAnswering(status: number, asked: string[] = []): Pick<FileTransferDependencies, 'readMediaRange'> {
	return {
		readMediaRange: async (_actor, mediaURL, range) => {
			asked.push(`${mediaURL} ${range}`);
			return status === 206 ? new Response('x', { status, headers: { 'content-range': 'bytes 0-0/12' } }) : Response.json({ error: 'not yours' }, { status });
		}
	};
}

describe('opening a messenger file', () => {
	const asked = { mediaURL: `https://relay.test/media/${digest}.png`, digest, contentType: 'image/png' };

	test('one already copied is answered with an address ready to read, once the messenger lets them read it', async () => {
		const calls = storeTakingUploads();
		const asks: string[] = [];
		const { values, record } = dependencies(messengerAnswering(206, asks));
		record.kept.set(digest, { path: filePath, sizeBytes: 91_000_000 });

		const answer = await prepareMedia(values, 'member-1', actor, asked);

		const address = `${projectURL}/storage/v1/object/sign/asset/${filePath}?token=t`;
		expect(answer).toEqual({ status: 200, body: { transfer: { state: 'ready', address, sizeBytes: 91_000_000 } } });
		expect(asks).toEqual([`${asked.mediaURL} bytes=0-0`]);
		expect(uploadsIn(calls)).toBe(0);
	});

	test.each([404, 502])('one the messenger answers %d for is opened for nobody and copied for nobody', async (status) => {
		const calls = storeTakingUploads();
		const { values, record } = dependencies(messengerAnswering(status));
		record.kept.set(digest, { path: filePath, sizeBytes: 12 });

		const answer = await prepareMedia(values, 'member-2', actor, asked);

		expect(answer).toEqual({ status, body: { error: 'not yours' } });
		expect(record.lookedFor).toEqual([]);
		expect(calls).toEqual([]);
	});

	test('an address answered to one is answered to another only once the messenger lets them read it too', async () => {
		const calls = storeTakingUploads();
		const bytes = new TextEncoder().encode('%PDF-1.7');
		const asks: string[] = [];
		const readMediaRange: FileTransferDependencies['readMediaRange'] = async ({ secret }, _mediaURL, range) => {
			asks.push(secret);
			return secret === 'refused' ? Response.json({ error: 'not yours' }, { status: 404 }) : rangeOf(bytes, range);
		};
		const { values } = dependencies({ readMediaRange });
		const openAs = (secret: string) => prepareMedia(values, secret, { kind: 'buzz-secret', secret }, { mediaURL: `https://relay.test/media/${digestOf(bytes)}.pdf` });

		const first = await openAs('first');
		const signedOnce = calls.filter((call) => call.url.includes('/object/sign/')).length;
		const second = await openAs('second');
		const refused = await openAs('refused');

		expect(second).toEqual(first);
		expect(calls.filter((call) => call.url.includes('/object/sign/'))).toHaveLength(signedOnce);
		expect(asks.slice(-2)).toEqual(['second', 'refused']);
		expect(refused).toEqual({ status: 404, body: { error: 'not yours' } });
	});

	test('an address is answered again for five minutes, and is good for an hour whenever it is answered', async () => {
		const calls = storeTakingUploads();
		const { values, record } = dependencies(messengerAnswering(206));
		record.kept.set(digest, { path: filePath, sizeBytes: 12 });
		const signings = () => calls.filter((call) => call.url.includes('/object/sign/'));
		const startedAt = new Date('2026-12-15T09:00:00Z').getTime();

		for (const minutes of [0, 4, 6]) {
			setSystemTime(new Date(startedAt + minutes * 60_000));
			await prepareMedia(values, 'member-1', actor, asked);
		}

		expect(signings().map((call) => call.body)).toEqual(Array(2).fill(JSON.stringify({ expiresIn: 65 * 60 })));
	});

	test('two who open it at once share one copy', async () => {
		const calls = storeTakingUploads();
		const bytes = new TextEncoder().encode('%PDF-1.7');
		const { values, record } = dependencies({ readMediaRange: async (_actor, _mediaURL, range) => rangeOf(bytes, range) });

		const answers = await Promise.all(
			['member-1', 'member-2'].map((memberID) =>
				prepareMedia(values, memberID, actor, { mediaURL: `https://relay.test/media/${digestOf(bytes)}.pdf` })
			)
		);

		expect(answers.map(({ body }) => body)).toEqual(Array(2).fill({ transfer: expect.objectContaining({ state: 'ready' }) }));
		expect(uploadsIn(calls)).toBe(1);
		expect(record.kept.size).toBe(1);
		expect(record.keptAttachments.has(digestOf(bytes))).toBe(true);
	});

	test('the blob is named by the digest in its address, the one the app reads it by, over the one the message claims', async () => {
		storeTakingUploads();
		const { values, record } = dependencies(messengerAnswering(206));
		const served = 'd'.repeat(64);
		record.kept.set(served, { path: filePath, sizeBytes: 12 });

		await prepareMedia(values, 'member-1', actor, { ...asked, mediaURL: `https://relay.test/media/${served}.jpg` });

		expect(record.lookedFor).toEqual([served]);
	});

	test('a file whose address names no digest is refused', async () => {
		const { values } = dependencies();

		const answer = await prepareMedia(values, 'member-1', actor, { mediaURL: 'https://relay.test/media/x.png' });

		expect(answer.status).toBe(400);
	});
});

const deck = '/workspace/private/people/person-1/deck.pptx';

function workspaceServing(file: { bytes: Uint8Array<ArrayBuffer>; lastModified: string }) {
	const asked: { requester: string; path: string; range: string }[] = [];
	const readWorkspaceRange: FileTransferDependencies['readWorkspaceRange'] = async (requester, path, range) => {
		asked.push({ requester, path, range });
		return rangeOf(file.bytes, range, { 'last-modified': file.lastModified });
	};
	return { asked, readWorkspaceRange };
}

describe('opening a workspace file', () => {
	const longAgo = 'Thu, 01 Oct 2026 00:00:00 GMT';
	const openDeck = (values: FileTransferDependencies) => prepareWorkspaceFile(values, 'member-1', 'sample@example.test', { path: deck });

	test('one the person may not read is refused with what the workspace said, and nothing is copied', async () => {
		const calls = storeTakingUploads();
		const { values } = dependencies({ readWorkspaceRange: async () => new Response('workspace path is not accessible', { status: 403 }) });

		const answer = await openDeck(values);

		expect(answer).toEqual({ status: 403, body: { error: 'workspace path is not accessible' } });
		expect(calls).toEqual([]);
	});

	test('a small one is read once as its person, copied from what was read, and opened in the first answer', async () => {
		const calls = storeTakingUploads();
		const bytes = bytesOfSize(50_000);
		const workspace = workspaceServing({ bytes, lastModified: longAgo });
		const { values, record } = dependencies(workspace);

		const answer = await openDeck(values);

		expect(answer).toMatchObject({ status: 200, body: { transfer: { state: 'ready' } } });
		expect(workspace.asked).toEqual([{ requester: 'sample@example.test', path: deck, range: `bytes=0-${uploadChunkBytes - 1}` }]);
		expect([...record.kept.keys()]).toEqual([digestOf(bytes)]);
		expect(record.keptAttachments.size).toBe(0);
		expect(uploadsIn(calls)).toBe(1);
	});

	test('one that changed keeping its size and its time is copied again, and one that did not is not', async () => {
		const calls = storeTakingUploads();
		const file = { bytes: bytesOfSize(50_000), lastModified: longAgo };
		const { values, record } = dependencies(workspaceServing(file));

		await openDeck(values);
		await openDeck(values);
		expect(uploadsIn(calls)).toBe(1);
		file.bytes = bytesOfSize(50_000, 7);
		await openDeck(values);

		expect(uploadsIn(calls)).toBe(2);
		expect([...record.kept.keys()].at(-1)).toBe(digestOf(file.bytes));
	});

	test('a large one is read whole to know it, and only its beginning when opened again', async () => {
		storeTakingUploads();
		const workspace = workspaceServing({ bytes: bytesOfSize(7_000_000), lastModified: longAgo });
		const { values } = dependencies(workspace);

		await openDeck(values);
		workspace.asked.length = 0;
		const again = await openDeck(values);

		expect(again).toMatchObject({ body: { transfer: { state: 'ready' } } });
		expect(workspace.asked.map((one) => one.range)).toEqual([`bytes=0-${uploadChunkBytes - 1}`]);
	});

	test('a large one written moments ago is read whole every time, since another write may carry the same time', async () => {
		storeTakingUploads();
		const file = { bytes: bytesOfSize(7_000_000), lastModified: new Date().toUTCString() };
		const { values, record } = dependencies(workspaceServing(file));

		await openDeck(values);
		const changed = file.bytes.slice();
		changed[6_999_999] = 255;
		file.bytes = changed;
		await openDeck(values);

		expect([...record.kept.keys()].at(-1)).toBe(digestOf(changed));
	});

	test.each([
		['is written in place', (bytes: Uint8Array<ArrayBuffer>) => bytes.slice().fill(1, 6_500_000)],
		['is cut short', (bytes: Uint8Array<ArrayBuffer>) => bytes.slice(0, 1_000_000)],
		['is emptied', () => new Uint8Array(0)],
		['grows', (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array([...bytes, 1])]
	])('a large one that %s between being read and being copied is kept nowhere', async (_change, changedTo) => {
		storeTakingUploads();
		const file = { bytes: bytesOfSize(7_000_000), lastModified: longAgo };
		const { readWorkspaceRange } = workspaceServing(file);
		let reads = 0;
		const { values, record } = dependencies({
			readWorkspaceRange: async (requester, path, range) => {
				reads += 1;
				if (reads === 3) file.bytes = changedTo(file.bytes);
				return readWorkspaceRange(requester, path, range);
			}
		});

		const answer = await openDeck(values);

		expect(answer.status).toBeGreaterThanOrEqual(400);
		expect(record.kept.size).toBe(0);
	});
});

describe('taking an upload the browser put in the store', () => {
	const object = `${companyID}/person/member-1/upload/1f0e`;
	const home = '/workspace/private/people/person-1';

	test('refuses one the member may not read before anything is written', async () => {
		storeRefusingToRead();
		const { values } = dependencies();

		const intoTheWorkspace = await takeUploadIntoWorkspace(values, 'member-2', 'other@example.test', { object, directoryPath: home, filename: 'copied.pdf' });
		const byATool = await takeFileIntoWorkspace(values, 'other@example.test', { path: object, directoryPath: home });
		const intoTheMessenger = await takeUploadIntoMessenger(values, 'member-2', actor, 'other@example.test', { object, filename: 'clip.mp4' });

		expect([intoTheWorkspace.status, byATool.status, intoTheMessenger.status]).toEqual([404, 404, 404]);
	});

	test.each([
		['by the Files screen', (values: FileTransferDependencies) => takeUploadIntoWorkspace(values, 'member-1', 'sample@example.test', { object, directoryPath: `${home}/`, filename: '../report.pdf' })],
		['by a tool', (values: FileTransferDependencies) => takeFileIntoWorkspace(values, 'sample@example.test', { path: object, directoryPath: `${home}/` })]
	])('into the workspace %s, writes it under the leaf of the name it came with, numbered when that is taken', async (_taker, take) => {
		storeTakingUploads('../report.pdf');
		const written: string[] = [];
		const { values } = dependencies({
			listWorkspaceDirectory: async () => ({ status: 200, body: { entries: [{ name: 'report.pdf' }] } }),
			writeWorkspaceFile: async ({ path }) => {
				written.push(path);
				return { status: 200, body: { sizeBytes: 12 } };
			}
		});

		const answer = await take(values);

		const path = `${home}/report (2).pdf`;
		expect(answer).toEqual({ status: 200, body: { transfer: { state: 'ready', file: { path, sizeBytes: 12 } } } });
		expect(written).toEqual([path]);
	});

	test('asked about again once it was taken, answers what it became instead of taking it twice', async () => {
		storeTakingUploads();
		let uploads = 0;
		const { values } = dependencies({
			uploadMedia: async () => {
				uploads += 1;
				return mediaKept('9f2c.mp4', 'video/mp4');
			}
		});
		const ask = () => takeUploadIntoMessenger(values, 'member-1', actor, 'sample@example.test', { object, filename: 'clip.mp4', contentType: 'video/mp4' });

		expect(await ask()).toEqual(await ask());
		expect(uploads).toBe(1);
	});
});

test.each([
	['report.pdf', ['notes.txt'], 'report.pdf'],
	['report.pdf', ['report.pdf', 'report (2).pdf'], 'report (3).pdf'],
	['README', ['README'], 'README (2)'],
	['.env', ['.env'], '.env (2)'],
	['분기 보고.pdf', ['분기 보고.pdf'.normalize('NFD')], '분기 보고 (2).pdf']
])('%s beside %j is kept as %s', (filename, taken, expected) => {
	expect(numberedUnlessFree(filename, new Set(taken.map((name) => name.normalize())))).toBe(expected);
});

describe('an upload the company computer failed to take', () => {
	const object = `${companyID}/person/member-1/upload/1f0e`;
	const asked = { object, filename: 'clip.mp4', contentType: 'video/mp4' };

	test.each([
		[
			'the messenger',
			(values: FileTransferDependencies) => takeUploadIntoMessenger(values, 'member-1', actor, 'sample@example.test', asked),
			{ uploadMedia: async () => ({ status: 502, body: { error: 'the disk is full' } }) }
		],
		[
			'the workspace',
			(values: FileTransferDependencies) =>
				takeUploadIntoWorkspace(values, 'member-1', 'sample@example.test', { ...asked, directoryPath: '/workspace/private/people/person-1' }),
			{ writeWorkspaceFile: async () => ({ status: 502, body: { error: 'the disk is full' } }) }
		],
		[
			'the workspace for a tool',
			(values: FileTransferDependencies) =>
				takeFileIntoWorkspace(values, 'sample@example.test', { path: object, directoryPath: '/workspace/private/people/person-1' }),
			{ writeWorkspaceFile: async () => ({ status: 502, body: { error: 'the disk is full' } }) }
		]
	])('by %s stays in the store for another try', async (_taker, take, failing) => {
		const calls = storeTakingUploads();

		const answer = await take(dependencies(failing).values);

		expect(answer).toEqual({ status: 502, body: { error: 'the disk is full' } });
		expect(calls.filter((call) => call.method === 'DELETE')).toEqual([]);
	});
});

function storeRefusingToRead(): void {
	globalThis.fetch = (async () => Response.json({ statusCode: '404', error: 'not_found' }, { status: 400 })) as unknown as typeof fetch;
}

describe('a file the messenger takes', () => {
	const object = `${companyID}/person/member-1/upload/1f0e`;
	const asked = { object, filename: 'clip.mp4', contentType: 'video/mp4' };

	async function sentWith(kept: ReturnType<typeof mediaKept> | { status: number; body: unknown }) {
		const calls = storeTakingUploads();
		const { values, record } = dependencies({ uploadMedia: async () => kept });
		const answer = await takeUploadIntoMessenger(values, 'member-1', actor, 'sample@example.test', asked);
		return { answer, record, calls };
	}

	test('unchanged becomes the copy its readers open, without going up again', async () => {
		const { answer, record, calls } = await sentWith(mediaKept('9f2c.mp4', 'video/mp4'));

		expect(answer.status).toBe(200);
		const path = record.kept.get('9f2c')?.path ?? '';
		expect(path).toStartWith(`${companyID}/file/`);
		expect(calls.find((call) => call.url.endsWith('/object/move'))?.body).toBe(
			JSON.stringify({ bucketId: 'asset', sourceKey: object, destinationKey: path })
		);
	});

	test('converted is let go of, since what was uploaded is not what the messenger keeps', async () => {
		const { record, calls } = await sentWith(mediaKept('7a1b.mp4', 'video/mp4', 'mov0'));

		expect(record.kept.size).toBe(0);
		expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
	});

	test.each([
		['unchanged', mediaKept('9f2c.mp4', 'video/mp4')],
		['converted', mediaKept('7a1b.mp4', 'video/mp4', 'mov0')]
	])('%s for a tool stays where it was uploaded, for the next tool that sends it', async (_, kept) => {
		const calls = storeTakingUploads();
		const { values } = dependencies({ uploadMedia: async () => kept });

		const answer = await serveFileSending(values, '/files/messenger', { requester: 'sample@example.test', path: object });

		expect(answer?.status).toBe(200);
		expect(calls.filter((call) => call.method === 'DELETE' || call.url.endsWith('/object/move'))).toEqual([]);
	});

	test('of a kind it does not take fails as exactly that, and is kept nowhere else', async () => {
		const { answer, record } = await sentWith({ status: 415, body: { error: 'disallowed content type: text/html' } });

		expect(answer).toMatchObject({ status: 415, body: { error: expect.stringContaining('disallowed content type: text/html') } });
		expect(record.kept.size).toBe(0);
	});
});

describe('keeping a file in the messenger under whose name it is sent', () => {
	const photoPath = '/workspace/private/people/person-1/photo.png';

	function keepingAsked(overrides: Partial<FileTransferDependencies>) {
		const workspace = workspaceHolding('PNG');
		const uploaded: unknown[] = [];
		const { values } = dependencies({
			readWorkspaceRange: workspace.read,
			uploadMedia: async (_sourceURL, _contentType, asWhom) => {
				uploaded.push(asWhom);
				return mediaKept('9f2c.png', 'image/png');
			},
			...overrides
		});
		return { values, uploaded, workspace };
	}

	test('a file sent under the requester\'s name is kept under their messenger credential', async () => {
		const askedFor: string[] = [];
		const { values, uploaded } = keepingAsked({
			messengerCredentialOfRequester: async (requesterEmail) => {
				askedFor.push(requesterEmail);
				return actor;
			}
		});

		const response = await serveFileSending(values, '/files/messenger', { requester: 'Sample@Example.test', path: photoPath, sentAs: 'requester' });

		expect(response?.status).toBe(200);
		expect(askedFor).toEqual(['sample@example.test']);
		expect(uploaded).toEqual([actor]);
	});

	test('a file sent with no sentAs is kept under the agent', async () => {
		const { values, uploaded } = keepingAsked({});

		const response = await serveFileSending(values, '/files/messenger', { requester: 'sample@example.test', path: photoPath });

		expect(response?.status).toBe(200);
		expect(uploaded).toEqual([undefined]);
	});

	test('a requester with no messenger credential is refused and nothing is read or uploaded', async () => {
		const { values, uploaded, workspace } = keepingAsked({ messengerCredentialOfRequester: async () => null });

		const response = await serveFileSending(values, '/files/messenger', { requester: 'sample@example.test', path: photoPath, sentAs: 'requester' });

		expect(response?.status).toBe(403);
		expect(await response?.json()).toEqual({
			error: expect.stringContaining('is kept or read under their name'),
			kind: 'not_allowed',
			file: photoPath
		});
		expect(uploaded).toEqual([]);
		expect(workspace.asked).toEqual([]);
	});

	test('a sentAs the relay does not know is refused before anything is asked', async () => {
		const { values, uploaded } = keepingAsked({});

		const response = await serveFileSending(values, '/files/messenger', { requester: 'sample@example.test', path: photoPath, sentAs: 'agent' });

		expect(response?.status).toBe(400);
		expect(uploaded).toEqual([]);
	});
});

describe('opening a file of a message for the person who asks', () => {
	const mediaURL = `https://relay.test/media/${digest}.pdf`;

	function openingAsked(readAs: Record<string, number>) {
		const calls = storeTakingUploads();
		const readers: string[] = [];
		const { values, record } = dependencies({
			messengerCredentialOfRequester: async (requesterEmail) =>
				requesterEmail === 'stranger@example.test' ? null : { kind: 'buzz-secret', secret: requesterEmail },
			readMediaRange: async ({ secret }) => {
				readers.push(secret);
				const status = readAs[secret] ?? 404;
				return status === 206 ? new Response('%', { status }) : Response.json({ error: 'not yours' }, { status });
			}
		});
		record.kept.set(digest, { path: filePath, sizeBytes: 91 });
		const open = (requester: string, path = mediaURL) =>
			serveToolFile(values, '/files/attachment', { requester, path, filename: '견적서.pdf', contentType: 'application/pdf' });
		return { open, calls, readers };
	}

	test('answers an address that saves under the name of the file once the messenger lets that person read it', async () => {
		const { open, readers } = openingAsked({ 'sample@example.test': 206 });

		const answer = await open('Sample@example.test');

		const address = `${projectURL}/storage/v1/object/sign/asset/${filePath}?token=t&download=${encodeURIComponent('견적서.pdf')}`;
		expect(await answer?.json()).toEqual({ transfer: { state: 'ready', address, sizeBytes: 91 } });
		expect(readers).toEqual(['sample@example.test']);
	});

	test('is refused to a colleague the messenger does not show the file to, though a copy is kept', async () => {
		const { open, calls } = openingAsked({ 'sample@example.test': 206 });

		const answer = await open('colleague@example.test');

		expect(answer?.status).toBe(404);
		expect(await answer?.json()).toMatchObject({ error: 'not yours', kind: 'not_found' });
		expect(calls).toEqual([]);
	});

	test('is refused to someone with no messenger credential before the messenger is asked', async () => {
		const { open, readers } = openingAsked({});

		expect((await open('stranger@example.test'))?.status).toBe(403);
		expect(readers).toEqual([]);
	});

	test('is refused for an address that names no blob', async () => {
		const { open, readers } = openingAsked({ 'sample@example.test': 206 });

		expect((await open('sample@example.test', 'https://relay.test/media/report.pdf'))?.status).toBe(400);
		expect(readers).toEqual([]);
	});
});

describe('handing the agent a file from the workspace to the messenger', () => {
	test('lends the messenger the file as the person reads it, and puts nothing in the store', async () => {
		const calls = storeTakingUploads();
		const workspace = workspaceHolding('%PDF-1.7');
		const uploads: { actor: unknown; sourceURL: string; contentType: string; bytes: string }[] = [];
		const { values } = dependencies({
			readWorkspaceRange: workspace.read,
			uploadMedia: async (sourceURL, contentType, asWhom) => {
				const lent = await servedLentSource(lentSources, new URL(sourceURL).pathname, new Request(sourceURL));
				uploads.push({ actor: asWhom, sourceURL, contentType, bytes: await lent.text() });
				return mediaKept('9f2c.pdf', 'application/pdf');
			}
		});

		const kept = await keepWorkspaceFileInTheMessenger(values, 'sample@example.test', agentDeck);

		expect(new Set(workspace.asked.map((asked) => asked.requester))).toEqual(new Set(['sample@example.test']));
		expect(uploads).toEqual([{ actor: undefined, sourceURL: expect.stringMatching(/^http:\/\/127\.0\.0\.1:18091\/files\/lent\/[0-9a-f-]{36}$/), contentType: 'application/pdf', bytes: '%PDF-1.7' }]);
		expect(kept).toEqual({
			filename: '분기 보고.pdf',
			contentType: 'application/pdf',
			address: 'http://127.0.0.1:3000/media/9f2c.pdf',
			digest: '9f2c',
			sizeBytes: 8
		});
		expect(calls).toEqual([]);
		expect(lentSources.size).toBe(0);
	});

	test('a file the messenger keeps converted is named and typed as what it keeps', async () => {
		storeTakingUploads();
		const { values } = dependencies({
			readWorkspaceRange: workspaceHolding('mov bytes').read,
			uploadMedia: async () => mediaKept('7a1b.mp4', 'video/mp4', 'mov0')
		});

		const kept = await keepWorkspaceFileInTheMessenger(values, 'sample@example.test', {
			filename: '현장 영상.mov',
			workspacePath: '/workspace/private/people/person-1/현장 영상.mov',
			contentType: 'video/quicktime'
		});

		expect(kept).toMatchObject({ filename: '현장 영상.mp4', contentType: 'video/mp4', address: 'http://127.0.0.1:3000/media/7a1b.mp4' });
	});

	test('a messenger that will not keep it fails with what the messenger said, and nothing stays lent', async () => {
		const calls = storeTakingUploads();
		const { values } = dependencies({
			readWorkspaceRange: workspaceHolding('%PDF-1.7').read,
			uploadMedia: async () => ({ status: 502, body: { error: 'the media store is full' } })
		});

		await expect(keepWorkspaceFileInTheMessenger(values, 'sample@example.test', agentDeck)).rejects.toThrow('the media store is full');
		expect(calls).toEqual([]);
		expect(lentSources.size).toBe(0);
	});

	test('a file the person may not read is never copied, and fails with what the workspace said', async () => {
		const calls = storeTakingUploads();
		const { values } = dependencies({
			readWorkspaceRange: async () => new Response('workspace path is not accessible', { status: 403 })
		});

		await expect(keepWorkspaceFileInTheMessenger(values, 'other@example.test', agentDeck)).rejects.toThrow('workspace path is not accessible');
		expect(uploadsIn(calls)).toBe(0);
	});
});

describe('opening a mail attachment', () => {
	const report = { mailbox: 'Work/Reports', messageUID: '42', partID: '1.2', sizeBytes: 9_400_000 };
	const openReport = (values: FileTransferDependencies, body: Record<string, unknown> = report) =>
		prepareMailAttachment(values, 'member-1', 'sample@example.test', body);

	function mailHolding(bytes: Uint8Array<ArrayBuffer>) {
		const asked: { requester: string; attachment: unknown }[] = [];
		const readMailAttachment: FileTransferDependencies['readMailAttachment'] = async (requester, attachment) => {
			asked.push({ requester, attachment });
			return new Response(bytes, { headers: { 'content-type': 'application/pdf' } });
		};
		return { asked, readMailAttachment };
	}

	test.each([{ messageUID: 'forty-two' }, { partID: '' }, { mailbox: ' ' }])('%j names no part, and nothing is read', async (wrong) => {
		const { values } = dependencies();

		expect((await openReport(values, { ...report, ...wrong })).status).toBe(400);
	});

	test('is read from the mail once, whole and as the person, however many times it is opened', async () => {
		const calls = storeTakingUploads();
		const bytes = bytesOfSize(7_000_000);
		const mail = mailHolding(bytes);
		const { values, record } = dependencies(mail);

		await openReport(values);
		const again = await openReport(values);

		expect(again).toMatchObject({ status: 200, body: { transfer: { state: 'ready' } } });
		expect(mail.asked).toEqual([{ requester: 'sample@example.test', attachment: { mailbox: 'Work/Reports', messageUID: '42', partID: '1.2' } }]);
		expect([...record.kept.keys()]).toEqual([digestOf(bytes)]);
		expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1);
	});

	test.each([
		{ said: 'one that goes up in one request is copied without asking whether a copy is kept', sizeBytes: 50, uploads: 1 },
		{ said: 'a larger one is answered by the copy its bytes already have', sizeBytes: 7_000_000, uploads: 0 }
	])('$said', async ({ sizeBytes, uploads }) => {
		const calls = storeTakingUploads();
		const bytes = bytesOfSize(sizeBytes);
		const { values, record } = dependencies(mailHolding(bytes));
		record.kept.set(digestOf(bytes), { path: `${companyID}/file/kept`, sizeBytes });

		expect(await openReport(values)).toMatchObject({ body: { transfer: { state: 'ready' } } });

		expect(uploadsIn(calls)).toBe(uploads);
	});

	test('a part of another size under the same number is another mail, and is read', async () => {
		storeTakingUploads();
		const mail = mailHolding(bytesOfSize(50));
		const { values } = dependencies(mail);

		await openReport(values);
		await openReport(values, { ...report, sizeBytes: 50 });

		expect(mail.asked).toHaveLength(2);
	});

	test('one whose copy was let go is read again', async () => {
		storeTakingUploads();
		const mail = mailHolding(bytesOfSize(50));
		const { values, record } = dependencies(mail);

		await openReport(values);
		record.kept.clear();
		setSystemTime(new Date(Date.now() + 6 * 60_000));

		expect(await openReport(values)).toMatchObject({ body: { transfer: { state: 'ready' } } });
		expect(mail.asked).toHaveLength(2);
	});

	test('one the mail refuses fails with what the mail said, and nothing is kept', async () => {
		const calls = storeTakingUploads();
		const { values } = dependencies({ readMailAttachment: async () => new Response('part 2 is 30000000 bytes, too large', { status: 413 }) });

		expect(await openReport(values)).toEqual({ status: 413, body: { error: 'part 2 is 30000000 bytes, too large' } });
		expect(uploadsIn(calls)).toBe(0);
	});
});
