import { afterEach, describe, expect, test } from 'bun:test';
import {
	keepWorkspaceFileInTheMessenger,
	prepareMailAttachment,
	prepareMedia,
	prepareWorkspaceFile,
	takeUploadIntoMessenger,
	takeUploadIntoWorkspace,
	type FileTransferDependencies
} from './file-transfer';
import { MessengerCopies } from './messenger-copies';
import { fileRecordInMemory } from './file-record-in-memory';
import { uploadChunkBytes } from '../../web/src/lib/file-store/store';
import { Transfers, type TransferEvent } from './transfers';

const realFetch = globalThis.fetch;
const projectURL = 'https://company.supabase.test';
const companyID = '43000000-0000-0000-0000-0000000000a0';
const actor = { kind: 'buzz-secret', secret: 'a-held-secret' };
const digest = 'c'.repeat(64);

afterEach(() => {
	globalThis.fetch = realFetch;
});

function storeHolding(sizes: Record<string, number>, signable: string[] = []): string[] {
	const asked: string[] = [];
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		const url = String(input);
		asked.push(url);
		const info = url.split('/storage/v1/object/info/authenticated/asset/')[1];
		if (info !== undefined) {
			return info in sizes ? Response.json({ size: sizes[info] }) : Response.json({ statusCode: '404' }, { status: 400 });
		}
		const signed = url.split('/storage/v1/object/sign/asset/')[1];
		if (signed !== undefined) {
			return signable.includes(signed)
				? Response.json({ signedURL: `/object/sign/asset/${signed}?token=t` })
				: Response.json({ statusCode: '404', error: 'not_found' }, { status: 400 });
		}
		return new Response('unexpected', { status: 599 });
	}) as typeof fetch;
	return asked;
}

function dependencies(overrides: Partial<FileTransferDependencies> = {}) {
	const started: string[] = [];
	const transfers = new Transfers(() => undefined);
	const original = transfers.start.bind(transfers);
	transfers.start = (key, watcher, work) => {
		started.push(key);
		original(key, watcher, async () => null);
	};
	const access = { projectURL, apiKey: 'publishable', accessToken: async () => 'token' };
	const record = fileRecordInMemory(() => 12);
	const neverAsked = async (): Promise<never> => {
		throw new Error('nothing should have been read');
	};
	const values: FileTransferDependencies = {
		companyID,
		hostAccess: access,
		memberAccess: () => access,
		transfers,
		messengerCopies: new MessengerCopies({ companyID, access, transfers, record, report: () => undefined }),
		readMediaRange: neverAsked,
		uploadMedia: neverAsked,
		listWorkspaceDirectory: async () => ({ status: 200, body: { entries: [] } }),
		readWorkspaceRange: neverAsked,
		readMailAttachmentRange: neverAsked,
		writeWorkspaceFile: neverAsked,
		report: () => undefined,
		...overrides
	};
	return { values, started, record };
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

describe('preparing a messenger file for reading', () => {
	const asked = { transferID: 'transfer-0001', mediaURL: `https://relay.test/media/${digest}.png`, digest, contentType: 'image/png' };

	test('one already copied is opened for whoever asked, once the messenger lets them read it', async () => {
		const asks: string[] = [];
		const { values, started, record } = dependencies(messengerAnswering(206, asks));
		record.kept.set(digest, { path: filePath, sizeBytes: 91_000_000 });

		const answer = await prepareMedia(values, 'member-1', actor, asked);

		const address = `${projectURL}/storage/v1/object/asset/${filePath}`;
		expect(answer).toEqual({ status: 200, body: { transfer: { state: 'ready', address, sizeBytes: 91_000_000 } } });
		expect(asks).toEqual([`${asked.mediaURL} bytes=0-0`]);
		expect(record.opened).toEqual([{ digest, readerMemberID: 'member-1' }]);
		expect(started).toEqual([]);
	});

	test.each([404, 502])('one the messenger answers %d for is opened for nobody and copied for nobody', async (status) => {
		const { values, started, record } = dependencies(messengerAnswering(status));
		record.kept.set(digest, { path: filePath, sizeBytes: 12 });

		const answer = await prepareMedia(values, 'member-2', actor, asked);

		expect(answer).toEqual({ status, body: { error: 'not yours' } });
		expect(record.opened).toEqual([]);
		expect(started).toEqual([]);
	});

	test('one not yet copied is answered as pending, and copied behind the answer', async () => {
		const { values, started } = dependencies(messengerAnswering(206));

		expect(await prepareMedia(values, 'member-1', actor, asked)).toEqual({ status: 200, body: { transfer: { state: 'pending' } } });
		expect(started).toEqual([`${digest}\nmember-1`]);
	});

	test('two who open it at once share one copy, and each is let in on their own', async () => {
		const calls = storeTakingUploads();
		const bytes = new TextEncoder().encode('%PDF-1.7');
		const named = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
		const done: string[] = [];
		const { values, record } = dependencies({
			transfers: new Transfers((event, memberID) => {
				if (event.kind === 'transfer.done') done.push(memberID);
			}),
			readMediaRange: async () => new Response(bytes, { status: 206, headers: { 'content-range': `bytes 0-${bytes.byteLength - 1}/${bytes.byteLength}` } })
		});
		const copies = new MessengerCopies({ companyID, access: values.hostAccess, transfers: values.transfers, record, report: () => undefined });

		for (const memberID of ['member-1', 'member-2']) {
			await prepareMedia({ ...values, messengerCopies: copies }, memberID, actor, { ...asked, transferID: `transfer-${memberID}`, mediaURL: `https://relay.test/media/${named}.pdf` });
		}
		for (let round = 0; round < 200 && done.length < 2; round += 1) await Bun.sleep(5);

		expect(done).toEqual(['member-1', 'member-2']);
		expect(calls.filter((call) => call.url.endsWith('/storage/v1/upload/resumable'))).toHaveLength(1);
		expect(record.opened.map((one) => one.readerMemberID)).toEqual(['member-1', 'member-2']);
	});

	test('the blob is named by the digest in its address, the one the app reads it by, over the one the message claims', async () => {
		const { values, started } = dependencies(messengerAnswering(206));
		const served = 'd'.repeat(64);

		await prepareMedia(values, 'member-1', actor, { ...asked, mediaURL: `https://relay.test/media/${served}.jpg` });

		expect(started).toEqual([`${served}\nmember-1`]);
	});

	test('a file whose address and message name no digest is refused', async () => {
		storeHolding({});
		const { values, started } = dependencies();

		const answer = await prepareMedia(values, 'member-1', actor, { transferID: 'transfer-0001', mediaURL: 'https://relay.test/media/x.png' });

		expect(answer.status).toBe(400);
		expect(started).toEqual([]);
	});

	test('a call without an id to answer it by is refused', async () => {
		storeHolding({});
		const { values, started } = dependencies();

		const answer = await prepareMedia(values, 'member-1', actor, { mediaURL: 'https://relay.test/media/x.png' });

		expect(answer.status).toBe(400);
		expect(started).toEqual([]);
	});
});

describe('preparing a workspace file for reading', () => {
	test('a file the person may not list is refused with what the workspace said, and nothing is copied', async () => {
		storeHolding({});
		const { values, started } = dependencies({
			listWorkspaceDirectory: async () => ({ status: 403, body: { error: 'workspace path is not accessible' } })
		});

		const answer = await prepareWorkspaceFile(values, 'member-2', 'other@example.test', {
			transferID: 'transfer-0002',
			path: '/workspace/private/people/person-1/salary.xlsx'
		});

		expect(answer).toEqual({ status: 403, body: { error: 'workspace path is not accessible' } });
		expect(started).toEqual([]);
	});

	test('a file that is not there is said to be not there', async () => {
		storeHolding({});
		const { values } = dependencies();

		const answer = await prepareWorkspaceFile(values, 'member-1', 'sample@example.test', {
			transferID: 'transfer-0002',
			path: '/workspace/private/people/person-1/gone.txt'
		});

		expect(answer.status).toBe(404);
	});

	test('is copied under the person who asked, which nobody else may read', async () => {
		storeHolding({});
		const { values, started } = dependencies({
			listWorkspaceDirectory: async () => ({
				status: 200,
				body: { entries: [{ name: 'deck.pptx', isDirectory: false, size: 70_000_000, modifiedAt: '2026-10-01T00:00:00Z' }] }
			})
		});

		await prepareWorkspaceFile(values, 'member-1', 'sample@example.test', {
			transferID: 'transfer-0002',
			path: '/workspace/private/people/person-1/deck.pptx'
		});

		expect(started).toHaveLength(1);
		expect(started[0]?.startsWith(`${companyID}/person/member-1/transfer/`)).toBe(true);
	});
});

describe('taking an upload the browser put in the store', () => {
	const object = `${companyID}/person/member-1/upload/1f0e`;

	test('into the workspace, refuses one the member may not read before anything is written', async () => {
		storeHolding({});
		const { values, started } = dependencies();

		const answer = await takeUploadIntoWorkspace(values, 'member-2', 'other@example.test', {
			transferID: 'transfer-0003',
			object,
			directoryPath: '/workspace/private/people/person-2',
			filename: 'copied.pdf'
		});

		expect(answer.status).toBe(404);
		expect(started).toEqual([]);
	});

	test('into the workspace, writes it under the leaf of the name it came with', async () => {
		storeHolding({ [object]: 12 });
		const { values, started } = dependencies();

		const answer = await takeUploadIntoWorkspace(values, 'member-1', 'sample@example.test', {
			transferID: 'transfer-0003',
			object,
			directoryPath: '/workspace/private/people/person-1/',
			filename: '../report.pdf'
		});

		expect(answer).toEqual({ status: 200, body: { transfer: { state: 'pending' } } });
		expect(started).toEqual(['upload\ntransfer-0003']);
	});

	test('into the messenger, refuses one the member may not sign for', async () => {
		storeHolding({});
		const { values, started } = dependencies();

		const answer = await takeUploadIntoMessenger(values, 'member-2', actor, 'other@example.test', {
			transferID: 'transfer-0004',
			object,
			filename: 'clip.mp4',
			contentType: 'video/mp4'
		});

		expect(answer.status).toBe(404);
		expect(started).toEqual([]);
	});
});

describe('an upload the company computer failed to take', () => {
	const object = `${companyID}/person/member-1/upload/1f0e`;
	const asked = { transferID: 'transfer-0005', object, filename: 'clip.mp4', contentType: 'video/mp4' };
	const kept = { address: 'http://127.0.0.1:3000/media/9f2c.mp4', digest: '9f2c', sourceDigest: 'mov0', sizeBytes: 12, contentType: 'video/mp4' };

	test.each([
		[
			'the messenger',
			(values: FileTransferDependencies) => takeUploadIntoMessenger(values, 'member-1', actor, 'sample@example.test', asked),
			(isTaken: boolean): Partial<FileTransferDependencies> => ({
				uploadMedia: async () => (isTaken ? { status: 200, body: { media: kept } } : { status: 502, body: { error: 'the disk is full' } })
			})
		],
		[
			'the workspace',
			(values: FileTransferDependencies) =>
				takeUploadIntoWorkspace(values, 'member-1', 'sample@example.test', { ...asked, directoryPath: '/workspace/private/people/person-1' }),
			(isTaken: boolean): Partial<FileTransferDependencies> => ({
				writeWorkspaceFile: async () => (isTaken ? { status: 200, body: { sizeBytes: 12 } } : { status: 502, body: { error: 'the disk is full' } })
			})
		]
	])('by %s stays in the store for another try, and is let go once it was taken', async (_taker, take, answering) => {
		const calls = storeTakingUploads();
		const told: string[] = [];
		const attempt = async (isTaken: boolean): Promise<void> => {
			const settled = new Promise<void>((resolve) => {
				const transfers = new Transfers((event) => {
					if (event.kind === 'transfer.progress') return;
					told.push(event.kind === 'transfer.failed' ? event.error : event.kind);
					resolve();
				});
				void take({ ...dependencies(answering(isTaken)).values, transfers });
			});
			await settled;
		};
		const letGo = () => calls.filter((call) => call.method === 'DELETE').length;

		await attempt(false);
		expect([...told, letGo()]).toEqual(['the disk is full', 0]);
		await attempt(true);
		expect([...told, letGo()]).toEqual(['the disk is full', 'transfer.done', 1]);
	});
});

type StoreCall = { method: string; url: string; body?: string };

function storeTakingUploads(): StoreCall[] {
	const calls: StoreCall[] = [];
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const method = init?.method ?? 'GET';
		calls.push({ method, url, body: typeof init?.body === 'string' ? init.body : undefined });
		if (url.endsWith('/storage/v1/upload/resumable')) {
			return new Response(null, { status: 201, headers: { location: `${projectURL}/storage/v1/upload/resumable/upload-1` } });
		}
		if (method === 'PATCH') return new Response(null, { status: 204 });
		const signed = url.split('/storage/v1/object/sign/asset/')[1];
		if (signed !== undefined) return Response.json({ signedURL: `/object/sign/asset/${signed}?token=t` });
		if (method === 'DELETE' || url.endsWith('/object/move')) return Response.json([]);
		if (url.includes('/storage/v1/object/info/') && url.includes('/upload/')) return Response.json({ size: 12 });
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

describe('a file the messenger takes', () => {
	const object = `${companyID}/person/member-1/upload/1f0e`;
	const asked = { transferID: 'transfer-0006', object, filename: 'clip.mp4', contentType: 'video/mp4' };

	async function sentWith(answer: ReturnType<typeof mediaKept> | { status: number; body: unknown }) {
		const calls = storeTakingUploads();
		const events: TransferEvent[] = [];
		const { values, record } = dependencies({ uploadMedia: async () => answer });
		const transfers = new Transfers((event) => events.push(event));
		await takeUploadIntoMessenger({ ...values, transfers }, 'member-1', actor, 'sample@example.test', asked);
		return { settled: await settledEventOf(events), record, calls };
	}

	test('unchanged becomes the copy its readers open, without going up again', async () => {
		const { settled, record, calls } = await sentWith(mediaKept('9f2c.mp4', 'video/mp4'));

		expect(settled.kind).toBe('transfer.done');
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

	test('of a kind it does not take fails as exactly that, and is kept nowhere else', async () => {
		const { settled, record } = await sentWith({ status: 415, body: { error: 'disallowed content type: text/html' } });

		expect(settled).toMatchObject({ kind: 'transfer.failed', status: 415, error: expect.stringContaining('disallowed content type: text/html') });
		expect(record.kept.size).toBe(0);
	});
});

describe('handing the agent a file from the workspace to the messenger', () => {
	test('reads it as the person answered, and has the messenger keep it as the agent that posts it', async () => {
		const calls = storeTakingUploads();
		const workspace = workspaceHolding('%PDF-1.7');
		const uploads: { actor: unknown; sourceURL: string; contentType: string }[] = [];
		const { values, record } = dependencies({
			readWorkspaceRange: workspace.read,
			uploadMedia: async (sourceURL, contentType, asWhom) => {
				uploads.push({ actor: asWhom, sourceURL, contentType });
				return mediaKept('9f2c.pdf', 'application/pdf');
			}
		});

		const kept = await keepWorkspaceFileInTheMessenger(values, 'sample@example.test', agentDeck);

		expect(workspace.asked).toEqual([{ requester: 'sample@example.test', path: agentDeck.workspacePath }]);
		expect(uploads).toEqual([{ actor: undefined, sourceURL: expect.stringContaining(`${companyID}/file/`), contentType: 'application/pdf' }]);
		expect(kept).toEqual({
			filename: '분기 보고.pdf',
			contentType: 'application/pdf',
			address: 'http://127.0.0.1:3000/media/9f2c.pdf',
			digest: '9f2c',
			sizeBytes: 8
		});
		expect(uploads[0]?.sourceURL).toContain(record.kept.get('9f2c')?.path ?? 'no copy');
		expect(calls.filter((call) => call.method === 'DELETE')).toEqual([]);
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

	test('a messenger that will not keep it fails with what the messenger said, and the copy is let go', async () => {
		const calls = storeTakingUploads();
		const { values } = dependencies({
			readWorkspaceRange: workspaceHolding('%PDF-1.7').read,
			uploadMedia: async () => ({ status: 502, body: { error: 'the media store is full' } })
		});

		await expect(keepWorkspaceFileInTheMessenger(values, 'sample@example.test', agentDeck)).rejects.toThrow('the media store is full');
		expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
	});

	test('a file the person may not read is never copied, and fails with what the workspace said', async () => {
		const calls = storeTakingUploads();
		const { values } = dependencies({
			readWorkspaceRange: async () => new Response('workspace path is not accessible', { status: 403 })
		});

		await expect(keepWorkspaceFileInTheMessenger(values, 'other@example.test', agentDeck)).rejects.toThrow('workspace path is not accessible');
		expect(calls.some((call) => call.url.endsWith('/storage/v1/upload/resumable'))).toBe(false);
	});
});

const quarterlyReport = { mailbox: 'Work/Reports', messageUID: '42', partID: '1.2' };

function mailPartServing(bytes: Uint8Array<ArrayBuffer>) {
	const asked: { requester: string; attachment: unknown; range: string }[] = [];
	const read: FileTransferDependencies['readMailAttachmentRange'] = async (requester, attachment, range) => {
		asked.push({ requester, attachment, range });
		const [first, last] = range.replace('bytes=', '').split('-').map(Number);
		const end = Math.min(last ?? bytes.byteLength - 1, bytes.byteLength - 1);
		return new Response(bytes.slice(first, end + 1), {
			status: 206,
			headers: { 'content-range': `bytes ${first}-${end}/${bytes.byteLength}`, 'content-type': 'application/pdf' }
		});
	};
	return { asked, read };
}

async function settledEventOf(events: TransferEvent[]): Promise<TransferEvent> {
	for (let attempt = 0; attempt < 200; attempt += 1) {
		const settled = events.find((event) => event.kind !== 'transfer.progress');
		if (settled) return settled;
		await Bun.sleep(5);
	}
	throw new Error('the copy never finished');
}

describe('preparing a mail attachment for reading', () => {
	test('a call that does not name the part it reads is refused, and nothing is copied', async () => {
		storeHolding({});
		const { values, started } = dependencies();

		for (const body of [
			{ ...quarterlyReport },
			{ ...quarterlyReport, transferID: 'transfer-0006', messageUID: 'forty-two' },
			{ ...quarterlyReport, transferID: 'transfer-0006', partID: '' },
			{ ...quarterlyReport, transferID: 'transfer-0006', mailbox: ' ' }
		]) {
			const answer = await prepareMailAttachment(values, 'member-1', 'sample@example.test', body);
			expect(answer.status).toBe(400);
		}
		expect(started).toEqual([]);
	});

	test('is copied under the person who asked, one copy for each part', async () => {
		storeHolding({});
		const { values, started } = dependencies();

		const answer = await prepareMailAttachment(values, 'member-1', 'sample@example.test', { ...quarterlyReport, transferID: 'transfer-0006' });
		await prepareMailAttachment(values, 'member-1', 'sample@example.test', { ...quarterlyReport, partID: '3', transferID: 'transfer-0007' });
		await prepareMailAttachment(values, 'member-2', 'other@example.test', { ...quarterlyReport, transferID: 'transfer-0008' });

		expect(answer).toEqual({ status: 200, body: { transfer: { state: 'pending' } } });
		expect(started).toHaveLength(3);
		expect(started[0]?.startsWith(`${companyID}/person/member-1/transfer/`)).toBe(true);
		expect(started[1]?.startsWith(`${companyID}/person/member-1/transfer/`)).toBe(true);
		expect(started[2]?.startsWith(`${companyID}/person/member-2/transfer/`)).toBe(true);
		expect(new Set(started).size).toBe(3);
	});

	test('a part copied before is answered at once from its copy, without the mail being read again', async () => {
		storeHolding({});
		const first = dependencies();
		await prepareMailAttachment(first.values, 'member-1', 'sample@example.test', { ...quarterlyReport, transferID: 'transfer-0006' });
		const copied = first.started[0] ?? '';
		storeHolding({ [copied]: 9_400_000 });
		const again = dependencies();

		const answer = await prepareMailAttachment(again.values, 'member-1', 'sample@example.test', { ...quarterlyReport, transferID: 'transfer-0009' });

		expect(answer).toEqual({
			status: 200,
			body: { transfer: { state: 'ready', address: `${projectURL}/storage/v1/object/asset/${copied}`, sizeBytes: 9_400_000 } }
		});
		expect(again.started).toEqual([]);
	});

	test('a part larger than one relay answer carries is copied through ranges read as the person who asked', async () => {
		const calls = storeTakingUploads();
		const part = new Uint8Array(7_000_000).map((_, index) => index % 251);
		const mail = mailPartServing(part);
		const events: TransferEvent[] = [];
		const { values } = dependencies({ readMailAttachmentRange: mail.read, transfers: new Transfers((event) => events.push(event)) });

		const answer = await prepareMailAttachment(values, 'member-1', 'sample@example.test', { ...quarterlyReport, transferID: 'transfer-0010' });
		const settled = await settledEventOf(events);

		expect(answer).toEqual({ status: 200, body: { transfer: { state: 'pending' } } });
		expect(mail.asked.map((one) => one.range)).toEqual([
			`bytes=0-${uploadChunkBytes - 1}`,
			`bytes=${uploadChunkBytes}-${2 * uploadChunkBytes - 1}`
		]);
		expect(mail.asked.every((one) => one.requester === 'sample@example.test')).toBe(true);
		expect(mail.asked[0]?.attachment).toEqual(quarterlyReport);
		const sent = calls.filter((call) => call.method === 'PATCH');
		expect(sent).toHaveLength(2);
		expect(settled).toMatchObject({ kind: 'transfer.done', transferID: 'transfer-0010', result: { sizeBytes: 7_000_000 } });
		const address = (settled as { result: { address: string } }).result.address;
		expect(address.startsWith(`${projectURL}/storage/v1/object/asset/${companyID}/person/member-1/transfer/`)).toBe(true);
	});

	test('a part the mail refuses fails the copy with what the mail said, and nothing is kept', async () => {
		const calls = storeTakingUploads();
		const events: TransferEvent[] = [];
		const { values } = dependencies({
			readMailAttachmentRange: async () => new Response('part 2 is 30000000 bytes, over the 26214400 bytes an attachment read returns', { status: 413 }),
			transfers: new Transfers((event) => events.push(event))
		});

		await prepareMailAttachment(values, 'member-1', 'sample@example.test', { ...quarterlyReport, transferID: 'transfer-0011' });
		const settled = await settledEventOf(events);

		expect(settled).toMatchObject({ kind: 'transfer.failed', transferID: 'transfer-0011', status: 413 });
		expect((settled as { error: string }).error).toContain('over the 26214400 bytes');
		expect(calls.some((call) => call.url.endsWith('/storage/v1/upload/resumable'))).toBe(false);
	});
});
