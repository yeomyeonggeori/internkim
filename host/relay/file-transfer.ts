import { newFilePath, objectAddress } from '../../web/src/lib/file-store/address';
import { TransferFailed, type StoreAccess, type TransferProgress } from '../../web/src/lib/file-store/store';
import { filenameAfterConversion } from './converted-filename';
import { digestInURL, type MessengerCopies } from './messenger-copies';
import {
	copyIntoStore,
	keptSizeOf,
	removeFromStore,
	signedReadURL,
	storeRangeReader,
	storeRangesAsStream,
	type RangedSource
} from './transfer-store';
import type { Transfers, TransferWatcher } from './transfers';

export type ActorCredential = { kind: string; secret: string };

export type Answered = { status: number; body: unknown };

export type FileTransferDependencies = {
	companyID: string;
	hostAccess: StoreAccess;
	memberAccess: (requesterEmail: string) => StoreAccess;
	transfers: Transfers;
	messengerCopies: MessengerCopies;
	readMediaRange: (actor: ActorCredential, mediaURL: string, rangeHeader: string) => Promise<Response>;
	uploadMedia: (sourceURL: string, contentType: string, actor?: ActorCredential) => Promise<Answered>;
	listWorkspaceDirectory: (requesterEmail: string, directoryPath: string) => Promise<Answered>;
	readWorkspaceRange: (requesterEmail: string, path: string, rangeHeader: string) => Promise<Response>;
	readMailAttachmentRange: (requesterEmail: string, attachment: MailAttachmentReference, rangeHeader: string) => Promise<Response>;
	writeWorkspaceFile: (
		write: { requester: string; permission?: string; path: string },
		body: ReadableStream<Uint8Array>
	) => Promise<Answered>;
	report: (line: string) => void;
};

export type WorkspaceFile = {
	filename: string;
	workspacePath: string;
	contentType: string;
};

export type MailAttachmentReference = {
	mailbox: string;
	messageUID: string;
	partID: string;
};

export type KeptAttachment = {
	filename: string;
	contentType: string;
	address: string;
	digest: string;
	sizeBytes: number;
};

const transferKind = 'transfer';
const uploadReadableSeconds = 60 * 60;
const transferIDPattern = /^[A-Za-z0-9-]{8,64}$/;
const messageUIDPattern = /^[1-9][0-9]{0,9}$/;
const defaultContentType = 'application/octet-stream';
const refusedByTheMessengerStatus = 415;

function text(body: Record<string, unknown>, field: string): string {
	const value = body[field];
	return typeof value === 'string' ? value.trim() : '';
}

function refused(status: number, error: string): Answered {
	return { status, body: { error } };
}

function pending(): Answered {
	return { status: 200, body: { transfer: { state: 'pending' } } };
}

function ready(projectURL: string, path: string, sizeBytes: number): Answered {
	return { status: 200, body: { transfer: { state: 'ready', address: objectAddress(projectURL, path), sizeBytes } } };
}

function digestOfText(value: string): string {
	return new Bun.CryptoHasher('sha256').update(value).digest('hex');
}

function reasonOf(body: unknown, status: number): string {
	const said = (body as { error?: unknown } | null)?.error;
	return typeof said === 'string' && said.trim() !== '' ? said : `answered ${status}`;
}

function personTransferPath(dependencies: FileTransferDependencies, memberID: string, key: string): string {
	return `${dependencies.companyID}/person/${memberID}/${transferKind}/${key}`;
}

function watcherOf(memberID: string, body: Record<string, unknown>): TransferWatcher | null {
	const transferID = text(body, 'transferID');
	return transferIDPattern.test(transferID) ? { memberID, transferID } : null;
}

async function preparedCopy(dependencies: FileTransferDependencies, path: string, startCopying: () => void): Promise<Answered> {
	if (!dependencies.transfers.isRunning(path)) {
		const keptBytes = await keptSizeOf(dependencies.hostAccess, path);
		if (keptBytes !== null) return ready(dependencies.hostAccess.projectURL, path, keptBytes);
	}
	startCopying();
	return pending();
}

function preparedPersonCopy(
	dependencies: FileTransferDependencies,
	path: string,
	watcher: TransferWatcher,
	source: RangedSource
): Promise<Answered> {
	return preparedCopy(dependencies, path, () =>
		dependencies.transfers.start(path, watcher, async (progress) => {
			const copied = await copyIntoStore(dependencies.hostAccess, path, defaultContentType, source, { onProgress: progress });
			return { address: objectAddress(dependencies.hostAccess.projectURL, path), sizeBytes: copied.sizeBytes };
		})
	);
}

async function refusalByTheMessenger(
	dependencies: FileTransferDependencies,
	actor: ActorCredential,
	mediaURL: string
): Promise<Answered | null> {
	const asked = await dependencies.readMediaRange(actor, mediaURL, 'bytes=0-0');
	if (asked.ok || asked.status === 416) {
		await asked.body?.cancel();
		return null;
	}
	return refused(asked.status, reasonOf(await asked.json().catch(() => null), asked.status));
}

export async function prepareMedia(
	dependencies: FileTransferDependencies,
	memberID: string,
	actor: ActorCredential,
	body: Record<string, unknown>
): Promise<Answered> {
	const watcher = watcherOf(memberID, body);
	const mediaURL = text(body, 'mediaURL');
	if (!watcher || !mediaURL) return refused(400, 'a media transfer names a transferID and the mediaURL it reads');
	const digest = digestInURL(mediaURL);
	if (!digest) return refused(400, `${mediaURL} names no blob by its digest`);
	const refusal = await refusalByTheMessenger(dependencies, actor, mediaURL);
	if (refusal) return refusal;
	const copies = dependencies.messengerCopies;
	const readable = await copies.readableBy(memberID, digest);
	if (readable) return { status: 200, body: { transfer: { state: 'ready', ...readable } } };
	const source: RangedSource = (rangeHeader) => dependencies.readMediaRange(actor, mediaURL, rangeHeader);
	copies.fillFor(watcher, { digest, contentType: text(body, 'contentType') || defaultContentType, source });
	return pending();
}

type WorkspaceEntry = { name: string; isDirectory: boolean; size: number; modifiedAt: string };

async function workspaceEntryOf(
	dependencies: FileTransferDependencies,
	requesterEmail: string,
	path: string
): Promise<{ entry: WorkspaceEntry } | { refusal: Answered }> {
	const slash = path.lastIndexOf('/');
	const directoryPath = path.slice(0, slash);
	const name = path.slice(slash + 1);
	if (slash <= 0 || !name) return { refusal: refused(400, 'a workspace file is named by its absolute path') };
	const listed = await dependencies.listWorkspaceDirectory(requesterEmail, directoryPath);
	if (listed.status !== 200) return { refusal: refused(listed.status, reasonOf(listed.body, listed.status)) };
	const entries = (listed.body as { entries?: unknown } | null)?.entries;
	const entry = (Array.isArray(entries) ? entries : []).find((one) => (one as WorkspaceEntry).name === name) as
		| WorkspaceEntry
		| undefined;
	if (!entry || entry.isDirectory) return { refusal: refused(404, `there is no file called ${name} in ${directoryPath}`) };
	return { entry };
}

export async function prepareWorkspaceFile(
	dependencies: FileTransferDependencies,
	memberID: string,
	requesterEmail: string,
	body: Record<string, unknown>
): Promise<Answered> {
	const watcher = watcherOf(memberID, body);
	const filePath = text(body, 'path');
	if (!watcher || !filePath.startsWith('/')) return refused(400, 'a file transfer names a transferID and the path it reads');
	const found = await workspaceEntryOf(dependencies, requesterEmail, filePath);
	if ('refusal' in found) return found.refusal;
	const key = digestOfText(`${filePath}\n${found.entry.size}\n${found.entry.modifiedAt}`);
	const source: RangedSource = (rangeHeader) => dependencies.readWorkspaceRange(requesterEmail, filePath, rangeHeader);
	return preparedPersonCopy(dependencies, personTransferPath(dependencies, memberID, key), watcher, source);
}

function mailAttachmentOf(body: Record<string, unknown>): MailAttachmentReference | null {
	const attachment = { mailbox: text(body, 'mailbox'), messageUID: text(body, 'messageUID'), partID: text(body, 'partID') };
	if (!attachment.mailbox || !messageUIDPattern.test(attachment.messageUID) || !attachment.partID) return null;
	return attachment;
}

export async function prepareMailAttachment(
	dependencies: FileTransferDependencies,
	memberID: string,
	requesterEmail: string,
	body: Record<string, unknown>
): Promise<Answered> {
	const watcher = watcherOf(memberID, body);
	const attachment = mailAttachmentOf(body);
	if (!watcher || !attachment) {
		return refused(400, 'a mail attachment transfer names a transferID and the mailbox, messageUID and partID it reads');
	}
	const key = digestOfText(['mail', attachment.mailbox, attachment.messageUID, attachment.partID].join('\n'));
	const source: RangedSource = (rangeHeader) => dependencies.readMailAttachmentRange(requesterEmail, attachment, rangeHeader);
	return preparedPersonCopy(dependencies, personTransferPath(dependencies, memberID, key), watcher, source);
}

async function letGoOfUpload(dependencies: FileTransferDependencies, object: string): Promise<void> {
	await removeFromStore(dependencies.hostAccess, object).catch((failure: unknown) => {
		dependencies.report(`the upload ${object} stays until its copies expire: ${failure instanceof Error ? failure.message : failure}`);
	});
}

type MediaKept = { address: string; digest: string; sourceDigest: string; sizeBytes: number; contentType: string };

async function keptInTheMessenger(
	dependencies: FileTransferDependencies,
	upload: { object: string; sourceURL: string; filename: string; contentType: string },
	actor?: ActorCredential
): Promise<KeptAttachment> {
	const answer = await dependencies.uploadMedia(upload.sourceURL, upload.contentType, actor);
	if (answer.status === refusedByTheMessengerStatus) {
		throw new TransferFailed(refusedByTheMessengerStatus, `the messenger does not take this kind of file: ${reasonOf(answer.body, answer.status)}`);
	}
	if (answer.status !== 200) throw new TransferFailed(answer.status, reasonOf(answer.body, answer.status));
	const media = (answer.body as { media?: MediaKept } | null)?.media;
	if (!media) throw new TransferFailed(502, 'the messenger kept the file and said nothing about where');
	if (media.digest === media.sourceDigest) await dependencies.messengerCopies.keepStored(upload.object, media.digest);
	else await letGoOfUpload(dependencies, upload.object);
	const filename = filenameAfterConversion(upload.filename, upload.contentType, media.contentType);
	return { filename, contentType: media.contentType, address: media.address, digest: media.digest, sizeBytes: media.sizeBytes };
}

export async function takeUploadIntoMessenger(
	dependencies: FileTransferDependencies,
	memberID: string,
	actor: ActorCredential,
	requesterEmail: string,
	body: Record<string, unknown>
): Promise<Answered> {
	const watcher = watcherOf(memberID, body);
	const upload = { object: text(body, 'object'), filename: text(body, 'filename'), contentType: text(body, 'contentType') || defaultContentType };
	if (!watcher || !upload.object || !upload.filename) {
		return refused(400, 'an upload names a transferID, the object it was put at and its filename');
	}
	let sourceURL: string;
	try {
		sourceURL = await signedReadURL(dependencies.memberAccess(requesterEmail), upload.object, uploadReadableSeconds);
	} catch (failure) {
		if (!(failure instanceof TransferFailed)) throw failure;
		return refused(failure.status, failure.message);
	}
	dependencies.transfers.start(`upload\n${watcher.transferID}`, watcher, async () => ({
		attachment: await keptInTheMessenger(dependencies, { ...upload, sourceURL }, actor)
	}));
	return pending();
}

export async function keepWorkspaceFileInTheMessenger(
	dependencies: FileTransferDependencies,
	requesterEmail: string,
	{ filename, contentType, workspacePath }: WorkspaceFile
): Promise<KeptAttachment> {
	const object = newFilePath(dependencies.companyID);
	const source: RangedSource = (rangeHeader) => dependencies.readWorkspaceRange(requesterEmail, workspacePath, rangeHeader);
	await copyIntoStore(dependencies.hostAccess, object, contentType, source);
	try {
		const sourceURL = await signedReadURL(dependencies.hostAccess, object, uploadReadableSeconds);
		return await keptInTheMessenger(dependencies, { object, sourceURL, filename, contentType });
	} catch (failure) {
		await letGoOfUpload(dependencies, object);
		throw failure;
	}
}

export function leafNameOf(offered: string): string {
	const named = offered.trim().replaceAll('\\', '/').split('/').pop()?.trim() ?? '';
	return ['', '.', '..', '.blueclaw'].includes(named) ? '' : named;
}

async function writtenFrom(
	dependencies: FileTransferDependencies,
	write: { requester: string; permission?: string; path: string },
	source: RangedSource,
	expectedBytes: number,
	progress?: TransferProgress
): Promise<{ path: string; sizeBytes: number }> {
	const written = await dependencies.writeWorkspaceFile(write, storeRangesAsStream(source, progress));
	if (written.status !== 200) throw new TransferFailed(written.status, reasonOf(written.body, written.status));
	const sizeBytes = (written.body as { sizeBytes?: unknown } | null)?.sizeBytes;
	if (sizeBytes !== expectedBytes) {
		throw new TransferFailed(502, `the workspace wrote ${String(sizeBytes)} bytes of a ${expectedBytes} byte file`);
	}
	return { path: write.path, sizeBytes: expectedBytes };
}

export async function takeUploadIntoWorkspace(
	dependencies: FileTransferDependencies,
	memberID: string,
	requesterEmail: string,
	body: Record<string, unknown>
): Promise<Answered> {
	const watcher = watcherOf(memberID, body);
	const object = text(body, 'object');
	const directoryPath = text(body, 'directoryPath').replace(/\/+$/, '');
	const filename = leafNameOf(text(body, 'filename'));
	if (!watcher || !object || !directoryPath.startsWith('/') || !filename) {
		return refused(400, 'an upload names a transferID, the object it was put at, a directory and a filename');
	}
	const memberAccess = dependencies.memberAccess(requesterEmail);
	const sizeBytes = await keptSizeOf(memberAccess, object);
	if (sizeBytes === null) return refused(404, `nothing this member may read was uploaded at ${object}`);
	const write = { requester: requesterEmail, path: `${directoryPath}/${filename}` };
	dependencies.transfers.start(`upload\n${watcher.transferID}`, watcher, async (progress) => {
		const file = await writtenFrom(dependencies, write, storeRangeReader(memberAccess, object), sizeBytes, progress);
		await letGoOfUpload(dependencies, object);
		return { file };
	});
	return pending();
}

export type UploadedFile = {
	requester: string;
	permission: string;
	object: string;
	filename: string;
};

export async function writeUploadIntoWorkspace(
	dependencies: FileTransferDependencies,
	{ requester, permission, object }: UploadedFile,
	path: string
): Promise<{ path: string; sizeBytes: number }> {
	const memberAccess = dependencies.memberAccess(requester);
	const sizeBytes = await keptSizeOf(memberAccess, object);
	if (sizeBytes === null) throw new TransferFailed(404, `nothing this member may read was uploaded at ${object}`);
	const written = await writtenFrom(dependencies, { requester, permission, path }, storeRangeReader(memberAccess, object), sizeBytes);
	await letGoOfUpload(dependencies, object);
	return written;
}
