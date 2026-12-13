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
import { transferChunkBytes } from './transfer-store';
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
	const neverAsked = async (): Promise<never> => {
		throw new Error('nothing should have been read');
	};
	const values: FileTransferDependencies = {
		companyID,
		hostAccess: access,
		memberAccess: () => access,
		transfers,
		messengerCopies: new MessengerCopies({ companyID, access, transfers, readerOf: neverAsked, report: () => undefined }),
		readMediaRange: neverAsked,
		uploadMedia: neverAsked,
		listWorkspaceDirectory: async () => ({ status: 200, body: { entries: [] } }),
		readWorkspaceRange: neverAsked,
		readMailAttachmentRange: neverAsked,
		writeWorkspaceFile: neverAsked,
		report: () => undefined,
		...overrides
	};
	return { values, started };
}

describe('preparing a messenger file for reading', () => {
	test('one already copied is answered at once, without the messenger being read', async () => {
		storeHolding({ [`${companyID}/shared/transfer/${digest}`]: 91_000_000 });
		const { values, started } = dependencies();

		const answer = await prepareMedia(values, 'member-1', actor, {
			transferID: 'transfer-0001',
			mediaURL: `https://relay.test/media/${digest}.png`,
			digest,
			contentType: 'image/png'
		});

		expect(answer).toEqual({
			status: 200,
			body: {
				transfer: {
					state: 'ready',
					address: `${projectURL}/storage/v1/object/asset/${companyID}/shared/transfer/${digest}`,
					sizeBytes: 91_000_000
				}
			}
		});
		expect(started).toEqual([]);
	});

	test('one not yet copied is answered as pending, and copied behind the answer', async () => {
		storeHolding({});
		const { values, started } = dependencies();

		const answer = await prepareMedia(values, 'member-1', actor, {
			transferID: 'transfer-0001',
			mediaURL: `https://relay.test/media/${digest}.mp4`,
			digest,
			contentType: 'video/mp4'
		});

		expect(answer).toEqual({ status: 200, body: { transfer: { state: 'pending' } } });
		expect(started).toEqual([`${companyID}/shared/transfer/${digest}`]);
	});

	test('the blob is named by the digest in its address, the one the app reads it by, over the one the message claims', async () => {
		storeHolding({});
		const { values, started } = dependencies();
		const served = 'd'.repeat(64);

		await prepareMedia(values, 'member-1', actor, {
			transferID: 'transfer-0001',
			mediaURL: `https://relay.test/media/${served}.jpg`,
			digest,
			contentType: 'image/jpeg'
		});

		expect(started).toEqual([`${companyID}/shared/transfer/${served}`]);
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
	const kept = { address: 'http://127.0.0.1:3000/media/9f2c.mp4', digest: '9f2c', sizeBytes: 12, contentType: 'video/mp4' };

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
		if (method === 'DELETE') return Response.json([]);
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

describe('handing the agent a file from the workspace to the messenger', () => {
	test('reads it as the person answered, copies it under them, and has the messenger keep it as them', async () => {
		const calls = storeTakingUploads();
		const workspace = workspaceHolding('%PDF-1.7');
		const uploads: { actor: unknown; sourceURL: string; contentType: string }[] = [];
		const { values } = dependencies({
			readWorkspaceRange: workspace.read,
			uploadMedia: async (asWhom, sourceURL, contentType) => {
				uploads.push({ actor: asWhom, sourceURL, contentType });
				return { status: 200, body: { media: { address: 'http://127.0.0.1:3000/media/9f2c.pdf', digest: '9f2c', sizeBytes: 8, contentType: 'application/pdf' } } };
			}
		});

		const kept = await keepWorkspaceFileInTheMessenger(values, 'member-1', actor, 'sample@example.test', agentDeck);

		expect(workspace.asked).toEqual([{ requester: 'sample@example.test', path: agentDeck.workspacePath }]);
		const opened = calls.find((call) => call.url.endsWith('/storage/v1/upload/resumable'));
		expect(opened).toBeDefined();
		const signed = calls.find((call) => call.url.includes('/storage/v1/object/sign/asset/'));
		expect(signed?.url).toContain(`/asset/${companyID}/person/member-1/transfer/`);
		expect(uploads).toHaveLength(1);
		expect(uploads[0]).toMatchObject({ actor, contentType: 'application/pdf' });
		expect(uploads[0]?.sourceURL).toContain(`${companyID}/person/member-1/transfer/`);
		expect(kept).toEqual({
			filename: '분기 보고.pdf',
			contentType: 'application/pdf',
			address: 'http://127.0.0.1:3000/media/9f2c.pdf',
			digest: '9f2c',
			sizeBytes: 8
		});
		expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
	});

	test('a file the messenger keeps converted is named and typed as what it keeps', async () => {
		storeTakingUploads();
		const { values } = dependencies({
			readWorkspaceRange: workspaceHolding('mov bytes').read,
			uploadMedia: async () => ({
				status: 200,
				body: { media: { address: 'http://127.0.0.1:3000/media/7a1b.mp4', digest: '7a1b', sizeBytes: 5, contentType: 'video/mp4' } }
			})
		});

		const kept = await keepWorkspaceFileInTheMessenger(values, 'member-1', actor, 'sample@example.test', {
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

		const failure = await keepWorkspaceFileInTheMessenger(values, 'member-1', actor, 'sample@example.test', agentDeck).catch(
			(caught: unknown) => caught
		);

		expect(String(failure)).toContain('the media store is full');
		expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
	});

	test('a file the person may not read is never copied, and fails with what the workspace said', async () => {
		const calls = storeTakingUploads();
		const { values } = dependencies({
			readWorkspaceRange: async () => new Response('workspace path is not accessible', { status: 403 })
		});

		const failure = await keepWorkspaceFileInTheMessenger(values, 'member-2', actor, 'other@example.test', agentDeck).catch(
			(caught: unknown) => caught
		);

		expect(String(failure)).toContain('workspace path is not accessible');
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
			`bytes=0-${transferChunkBytes - 1}`,
			`bytes=${transferChunkBytes}-${2 * transferChunkBytes - 1}`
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
