import { describe, expect, test } from 'bun:test';
import { FileCopies } from './file-copies';
import { fileRecordInMemory } from './file-record-in-memory';
import type { FileTransferDependencies } from './file-transfer';
import { HeldAsks } from './held-asks';
import { serveToolFile } from './tool-files';

const home = '/workspace/private/people/member-1';
const report = `${home}/report.pdf`;

function dependencies(overrides: Partial<FileTransferDependencies> = {}): FileTransferDependencies {
	const access = { projectURL: 'https://company.supabase.test', apiKey: 'publishable', accessToken: async () => 'token' };
	const neverAsked = async (): Promise<never> => {
		throw new Error('nothing should have been asked');
	};
	return {
		companyID: 'company-1',
		hostAccess: access,
		memberAccess: () => access,
		asks: new HeldAsks(5),
		copies: new FileCopies({ companyID: 'company-1', access, record: fileRecordInMemory(() => 12), report: () => undefined }),
		digestsRead: new Map(),
		readMediaRange: neverAsked,
		messengerCredentialOfRequester: neverAsked,
		uploadMedia: neverAsked,
		lendToTheMessenger: () => {
			throw new Error('nothing should have been lent');
		},
		listWorkspaceDirectory: async () => ({ status: 200, body: { entries: [{ name: 'report.pdf' }] } }),
		readWorkspaceRange: async () => new Response('0123456789ab', { status: 206, headers: { 'content-range': 'bytes 0-11/12' } }),
		readMailAttachment: neverAsked,
		writeWorkspaceFile: neverAsked,
		report: () => undefined,
		...overrides
	};
}

async function answered(response: Promise<Response | null>): Promise<{ status?: number; body: unknown }> {
	const settled = await response;
	return { status: settled?.status, body: await settled?.json() };
}

function intoHome(values: FileTransferDependencies, heldMilliseconds?: number) {
	return answered(serveToolFile(values, '/files/workspace', { requester: 'Sample@Example.test', path: report, directoryPath: home }, heldMilliseconds));
}

describe('a file a tool asks the company computer for', () => {
	test('is added to the folder as the person who asked, beside the one already there', async () => {
		const written: { requester: string; path: string }[] = [];
		const values = dependencies({
			writeWorkspaceFile: async ({ requester, path }) => {
				written.push({ requester, path });
				return { status: 200, body: { sizeBytes: 12 } };
			}
		});

		const file = { path: `${home}/report (2).pdf`, sizeBytes: 12 };
		expect(await intoHome(values)).toEqual({ status: 200, body: { transfer: { state: 'ready', file } } });
		expect(await intoHome(values)).toEqual({ status: 200, body: { transfer: { state: 'ready', file } } });
		expect(written).toEqual([{ requester: 'sample@example.test', path: file.path }]);
	});

	test('that takes longer than a tool may wait says how far it got, and is joined by the next call', async () => {
		const writing = Promise.withResolvers<{ status: number; body: unknown }>();
		let writes = 0;
		const values = dependencies({
			writeWorkspaceFile: () => {
				writes += 1;
				return writing.promise;
			}
		});

		expect(await intoHome(values, 10)).toMatchObject({ status: 200, body: { transfer: { state: 'pending' } } });
		writing.resolve({ status: 200, body: { sizeBytes: 12 } });

		expect(await intoHome(values)).toMatchObject({ status: 200, body: { transfer: { state: 'ready' } } });
		expect(writes).toBe(1);
	});

	test('is refused as the kernel refused it, naming the file', async () => {
		const values = dependencies({ writeWorkspaceFile: async () => ({ status: 403, body: { error: 'permission denied' } }) });

		expect(await intoHome(values)).toEqual({ status: 403, body: { error: 'permission denied', kind: 'not_allowed', file: report } });
	});

	test('is handed to nobody when the call names nobody', async () => {
		expect(await answered(serveToolFile(dependencies(), '/files/download', { path: report }))).toMatchObject({ status: 400 });
	});

	test('leaves every other path to whoever answers it', async () => {
		expect(await serveToolFile(dependencies(), '/files/open', { requester: 'sample@example.test', path: report })).toBeNull();
	});
});
