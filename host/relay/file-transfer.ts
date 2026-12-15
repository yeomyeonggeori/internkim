import { newFilePath } from '../../web/src/lib/file-store/address';
import { keptFileOf, TransferFailed, uploadChunkBytes, type KeptFile, type StoreAccess, type TransferProgress } from '../../web/src/lib/file-store/store';
import { filenameAfterConversion } from './converted-filename';
import { digestInURL, type FileCopies, type FileOriginal, type OpenedCopy } from './file-copies';
import type { Answered, HeldAsks } from './held-asks';
import {
	copyIntoStore,
	digestOfBytes,
	digestOfWhole,
	rangeFrom,
	refusalOf,
	removeFromStore,
	signedReadURL,
	sourceOfBytes,
	storeRangeReader,
	storeRangesAsStream,
	wholeBodyOf,
	type RangedSource
} from './transfer-store';

export type ActorCredential = { kind: string; secret: string };

export type FileTransferDependencies = {
	companyID: string;
	hostAccess: StoreAccess;
	memberAccess: (requesterEmail: string) => StoreAccess;
	asks: HeldAsks;
	copies: FileCopies;
	digestsRead: Map<string, string>;
	readMediaRange: (actor: ActorCredential, mediaURL: string, rangeHeader: string) => Promise<Response>;
	uploadMedia: (sourceURL: string, contentType: string, actor?: ActorCredential) => Promise<Answered>;
	listWorkspaceDirectory: (requesterEmail: string, directoryPath: string) => Promise<Answered>;
	readWorkspaceRange: (requesterEmail: string, path: string, rangeHeader: string) => Promise<Response>;
	readMailAttachment: (requesterEmail: string, attachment: MailAttachmentReference) => Promise<Response>;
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

type FileToDigest = { digested: () => Promise<Omit<FileOriginal, 'read'>>; read: FileOriginal['read'] };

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

const uploadReadableSeconds = 60 * 60;
const uploadRememberedMilliseconds = 10 * 60_000;
const changesShowAfterMilliseconds = 2_000;
const mostDigestsRemembered = 10_000;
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

function reasonOf(body: unknown, status: number): string {
	const said = (body as { error?: unknown } | null)?.error;
	return typeof said === 'string' && said.trim() !== '' ? said : `answered ${status}`;
}

function keyOf(...parts: string[]): string {
	return JSON.stringify(parts);
}

async function openedUnlessKnown(
	{ copies, digestsRead }: FileTransferDependencies,
	key: string,
	file: FileToDigest,
	progress: TransferProgress
): Promise<OpenedCopy> {
	const known = digestsRead.get(key);
	const identity = known ? { digest: known } : await file.digested();
	digestsRead.delete(key);
	const opened = await copies.opened({ ...identity, read: file.read }, progress);
	if (digestsRead.size >= mostDigestsRemembered) digestsRead.clear();
	digestsRead.set(key, identity.digest);
	return opened;
}

export async function prepareMedia(
	dependencies: FileTransferDependencies,
	memberID: string,
	actor: ActorCredential,
	body: Record<string, unknown>
): Promise<Answered> {
	const mediaURL = text(body, 'mediaURL');
	const digest = digestInURL(mediaURL);
	if (!digest) return refused(400, `${mediaURL} names no blob by its digest`);
	return dependencies.asks.ask(keyOf('media', memberID, mediaURL), async (progress) => {
		const source: RangedSource = (rangeHeader) => dependencies.readMediaRange(actor, mediaURL, rangeHeader);
		const permitted = await source('bytes=0-0');
		if (!permitted.ok && permitted.status !== 416) throw await refusalOf(permitted);
		await permitted.body?.cancel();
		const contentType = text(body, 'contentType') || defaultContentType;
		return dependencies.copies.opened({ digest, read: async () => ({ contentType, source }) }, progress);
	});
}

export async function prepareWorkspaceFile(
	dependencies: FileTransferDependencies,
	memberID: string,
	requesterEmail: string,
	body: Record<string, unknown>
): Promise<Answered> {
	const path = text(body, 'path');
	if (!namesTheWorkspace(path)) return refused(400, 'a workspace file is named by its absolute path');
	return dependencies.asks.ask(keyOf('workspace', memberID, path), (progress) => openedWorkspaceFile(dependencies, requesterEmail, path, progress));
}

function workspaceSourceOf(dependencies: FileTransferDependencies, requesterEmail: string, path: string): RangedSource {
	return (rangeHeader) => dependencies.readWorkspaceRange(requesterEmail, path, rangeHeader);
}

async function openedWorkspaceFile(
	dependencies: FileTransferDependencies,
	requesterEmail: string,
	path: string,
	progress: TransferProgress
): Promise<OpenedCopy> {
	const source = workspaceSourceOf(dependencies, requesterEmail, path);
	const first = await rangeFrom(source, 0);
	const firstDigest = digestOfBytes(first.bytes);
	if (first.bytes.byteLength === first.totalBytes) {
		const read = async () => ({ contentType: defaultContentType, source: sourceOfBytes(first.bytes) });
		return dependencies.copies.opened({ digest: firstDigest, read }, progress);
	}
	const file = { digested: async () => ({ digest: await digestOfWhole(first, source) }), read: async () => ({ contentType: defaultContentType, source }) };
	const wouldShowAChange = Date.now() - Date.parse(first.lastModified) > changesShowAfterMilliseconds;
	if (!wouldShowAChange) return dependencies.copies.opened({ ...(await file.digested()), read: file.read }, progress);
	const key = keyOf('workspace', requesterEmail, path, String(first.totalBytes), first.lastModified, firstDigest);
	return openedUnlessKnown(dependencies, key, file, progress);
}

export async function prepareMailAttachment(
	dependencies: FileTransferDependencies,
	memberID: string,
	requesterEmail: string,
	body: Record<string, unknown>
): Promise<Answered> {
	const attachment = { mailbox: text(body, 'mailbox'), messageUID: text(body, 'messageUID'), partID: text(body, 'partID') };
	if (!attachment.mailbox || !messageUIDPattern.test(attachment.messageUID) || !attachment.partID) {
		return refused(400, 'a mail attachment is named by its mailbox, messageUID and partID');
	}
	const key = keyOf('mail', memberID, ...Object.values(attachment), String(body.sizeBytes));
	return dependencies.asks.ask(key, (progress) => openedUnlessKnown(dependencies, key, mailPartOf(dependencies, requesterEmail, attachment), progress));
}

function mailPartOf(dependencies: FileTransferDependencies, requesterEmail: string, attachment: MailAttachmentReference): FileToDigest {
	let reading: Promise<{ bytes: Uint8Array<ArrayBuffer>; contentType: string }> | undefined;
	const readOnce = () => (reading ??= mailPartRead(dependencies, requesterEmail, attachment));
	return {
		digested: async () => {
			const { bytes } = await readOnce();
			return { digest: digestOfBytes(bytes), isCheaperToCopyThanToLookFor: bytes.byteLength <= uploadChunkBytes };
		},
		read: async () => {
			const { bytes, contentType } = await readOnce();
			return { contentType, source: sourceOfBytes(bytes) };
		}
	};
}

async function mailPartRead(dependencies: FileTransferDependencies, requesterEmail: string, attachment: MailAttachmentReference) {
	const part = await dependencies.readMailAttachment(requesterEmail, attachment);
	if (!part.ok) throw await refusalOf(part);
	return { bytes: new Uint8Array(await part.arrayBuffer()), contentType: part.headers.get('content-type') || defaultContentType };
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
	if (media.digest === media.sourceDigest) await dependencies.copies.keepStored(upload.object, media.digest);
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
	const upload = { object: text(body, 'object'), filename: text(body, 'filename'), contentType: text(body, 'contentType') || defaultContentType };
	if (!upload.object || !upload.filename) return refused(400, 'an upload names the object it was put at and its filename');
	const take = async () => {
		const sourceURL = await signedReadURL(dependencies.memberAccess(requesterEmail), upload.object, uploadReadableSeconds);
		return { attachment: await keptInTheMessenger(dependencies, { ...upload, sourceURL }, actor) };
	};
	return dependencies.asks.ask(keyOf('messenger upload', memberID, upload.object), take, uploadRememberedMilliseconds);
}

export async function keepWorkspaceFileInTheMessenger(
	dependencies: FileTransferDependencies,
	requesterEmail: string,
	{ filename, contentType, workspacePath }: WorkspaceFile
): Promise<KeptAttachment> {
	const object = newFilePath(dependencies.companyID);
	const source = workspaceSourceOf(dependencies, requesterEmail, workspacePath);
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

export type UploadedFile = {
	requester: string;
	permission?: string;
	object: string;
	filename: string;
};

export async function writeUploadIntoWorkspace(
	dependencies: FileTransferDependencies,
	{ requester, permission, object }: Omit<UploadedFile, 'filename'>,
	path: string,
	progress?: TransferProgress
): Promise<{ path: string; sizeBytes: number }> {
	const memberAccess = dependencies.memberAccess(requester);
	const uploaded = await keptFileOf(memberAccess, object);
	if (!uploaded) throw new TransferFailed(404, `nothing this member may read was uploaded at ${object}`);
	const written = await writtenFrom(dependencies, { requester, permission, path }, storeRangeReader(memberAccess, object), uploaded.sizeBytes, progress);
	await letGoOfUpload(dependencies, object);
	return written;
}

export async function takeUploadIntoWorkspace(
	dependencies: FileTransferDependencies,
	memberID: string,
	requesterEmail: string,
	body: Record<string, unknown>
): Promise<Answered> {
	const object = text(body, 'object');
	const directoryPath = text(body, 'directoryPath').replace(/\/+$/, '');
	const filename = leafNameOf(text(body, 'filename'));
	if (!object || !directoryPath.startsWith('/') || !filename) {
		return refused(400, 'an upload names the object it was put at, a directory and a filename');
	}
	const take = async (progress: TransferProgress) => {
		const path = `${directoryPath}/${await nameFreeIn(dependencies, requesterEmail, directoryPath, filename)}`;
		return { file: await writeUploadIntoWorkspace(dependencies, { requester: requesterEmail, object }, path, progress) };
	};
	return dependencies.asks.ask(keyOf('workspace upload', memberID, object), take, uploadRememberedMilliseconds);
}

async function nameFreeIn(
	dependencies: FileTransferDependencies,
	requesterEmail: string,
	directoryPath: string,
	filename: string
): Promise<string> {
	const listed = await dependencies.listWorkspaceDirectory(requesterEmail, directoryPath);
	if (listed.status !== 200) throw new TransferFailed(listed.status, reasonOf(listed.body, listed.status));
	const entries = (listed.body as { entries?: { name: string }[] } | null)?.entries ?? [];
	return numberedUnlessFree(filename, new Set(entries.map((entry) => entry.name.normalize())));
}

export function numberedUnlessFree(filename: string, taken: ReadonlySet<string>): string {
	const [, base = filename, extension = ''] = filename.match(/^(.+?)(\.[^.]+)?$/) ?? [];
	let name = filename;
	for (let copy = 2; taken.has(name.normalize()); copy += 1) name = `${base} (${copy})${extension}`;
	return name;
}

export type FileToSend = { filename: string; contentType: string; body: ReadableStream<Uint8Array> };

export type OpenedToSend = KeptFile & { address: string };

function namesTheWorkspace(path: string): boolean {
	return path.startsWith('/');
}

function contentTypeOfName(filename: string): string {
	return Bun.file(filename).type || defaultContentType;
}

function leafNameOfASentFile(path: string): string {
	const filename = leafNameOf(path);
	if (!filename) throw new TransferFailed(400, `${path} names no file to send`);
	return filename;
}

async function keptToSend(
	dependencies: FileTransferDependencies,
	requesterEmail: string,
	path: string
): Promise<{ access: StoreAccess; kept: KeptFile }> {
	const access = dependencies.memberAccess(requesterEmail);
	const kept = await keptFileOf(access, path);
	if (!kept) throw new TransferFailed(404, `the store keeps nothing at ${path} that ${requesterEmail} may read`);
	return { access, kept: { ...kept, filename: kept.filename || leafNameOfASentFile(path) } };
}

export async function readToSend(dependencies: FileTransferDependencies, requesterEmail: string, path: string): Promise<FileToSend> {
	if (namesTheWorkspace(path)) {
		const filename = leafNameOfASentFile(path);
		const body = await wholeBodyOf(await dependencies.readWorkspaceRange(requesterEmail, path, 'bytes=0-'));
		return { filename, contentType: contentTypeOfName(filename), body };
	}
	const { access, kept } = await keptToSend(dependencies, requesterEmail, path);
	const body = await wholeBodyOf(await storeRangeReader(access, path)('bytes=0-'));
	return { filename: kept.filename, contentType: kept.contentType, body };
}

export async function openToSend(dependencies: FileTransferDependencies, requesterEmail: string, path: string): Promise<OpenedToSend> {
	if (namesTheWorkspace(path)) {
		const filename = leafNameOfASentFile(path);
		const copy = await openedWorkspaceFile(dependencies, requesterEmail, path, () => undefined);
		return { address: copy.address, sizeBytes: copy.sizeBytes, filename, contentType: contentTypeOfName(filename) };
	}
	const { access, kept } = await keptToSend(dependencies, requesterEmail, path);
	return { ...kept, address: await signedReadURL(access, path, uploadReadableSeconds) };
}

export async function keepInTheMessenger(dependencies: FileTransferDependencies, requesterEmail: string, path: string): Promise<KeptAttachment> {
	if (namesTheWorkspace(path)) {
		const filename = leafNameOfASentFile(path);
		return keepWorkspaceFileInTheMessenger(dependencies, requesterEmail, { filename, contentType: contentTypeOfName(filename), workspacePath: path });
	}
	const { access, kept } = await keptToSend(dependencies, requesterEmail, path);
	const sourceURL = await signedReadURL(access, path, uploadReadableSeconds);
	return keptInTheMessenger(dependencies, { object: path, sourceURL, filename: kept.filename, contentType: kept.contentType });
}
