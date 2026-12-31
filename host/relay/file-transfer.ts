import { readableForSeconds } from '../../web/src/lib/file-store/address';
import { keptFileOf, TransferFailed, uploadChunkBytes, type KeptFile, type StoreAccess, type TransferProgress } from '../../web/src/lib/file-store/store';
import { filenameAfterConversion } from './converted-filename';
import { digestInURL, type FileCopies, type FileOriginal, type OpenedCopy } from './file-copies';
import type { Answered, HeldAsks } from './held-asks';
import {
	digestOfBytes,
	digestOfWhole,
	rangeFrom,
	refusalOf,
	removeFromStore,
	signedReadURL,
	sourceOfBytes,
	storeRangeReader,
	storeRangesAsStream,
	totalBytesOf,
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
	messengerCredentialOfRequester: (requesterEmail: string) => Promise<ActorCredential | null>;
	uploadMedia: (sourceURL: string, contentType: string, actor?: ActorCredential) => Promise<Answered>;
	lendToTheMessenger: (source: RangedSource) => { sourceURL: string; release: () => void };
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
	const contentType = text(body, 'contentType') || defaultContentType;
	return dependencies.asks.ask(keyOf('media', memberID, mediaURL), (progress) =>
		openedMedia(dependencies, actor, { mediaURL, digest, contentType }, progress)
	);
}

export async function openMessengerAttachment(
	dependencies: FileTransferDependencies,
	actor: ActorCredential,
	mediaURL: string,
	contentType = defaultContentType
): Promise<OpenedCopy> {
	const digest = digestInURL(mediaURL);
	if (!digest) throw new TransferFailed(400, `${mediaURL} names no blob by its digest`);
	return openedMedia(dependencies, actor, { mediaURL, digest, contentType });
}

async function openedMedia(
	dependencies: FileTransferDependencies,
	actor: ActorCredential,
	{ mediaURL, digest, contentType }: { mediaURL: string; digest: string; contentType: string },
	progress?: TransferProgress
): Promise<OpenedCopy> {
	const source: RangedSource = (rangeHeader) => dependencies.readMediaRange(actor, mediaURL, rangeHeader);
	const permitted = await source('bytes=0-0');
	if (!permitted.ok && permitted.status !== 416) throw await refusalOf(permitted);
	await permitted.body?.cancel();
	return dependencies.copies.opened({ digest, read: async () => ({ contentType, source }), isMessengerAttachment: true }, progress);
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
	upload: { object?: string; staysUploaded?: boolean; sourceURL: string; filename: string; contentType: string },
	actor?: ActorCredential
): Promise<KeptAttachment> {
	const answer = await dependencies.uploadMedia(upload.sourceURL, upload.contentType, actor);
	if (answer.status === refusedByTheMessengerStatus) {
		throw new TransferFailed(refusedByTheMessengerStatus, `the messenger does not take this kind of file: ${reasonOf(answer.body, answer.status)}`);
	}
	if (answer.status !== 200) throw new TransferFailed(answer.status, reasonOf(answer.body, answer.status));
	const media = (answer.body as { media?: MediaKept } | null)?.media;
	if (!media) throw new TransferFailed(502, 'the messenger kept the file and said nothing about where');
	if (upload.object && media.digest === media.sourceDigest) await dependencies.copies.keepStoredAttachment(upload.object, media.digest, upload.staysUploaded);
	else if (upload.object && !upload.staysUploaded) await letGoOfUpload(dependencies, upload.object);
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
	const take = async () => ({ attachment: await keepInTheMessenger(dependencies, requesterEmail, upload.object, { actor, filename: upload.filename }) });
	return dependencies.asks.ask(keyOf('messenger upload', memberID, upload.object), take, uploadRememberedMilliseconds);
}

export async function keepWorkspaceFileInTheMessenger(
	dependencies: FileTransferDependencies,
	requesterEmail: string,
	{ filename, contentType, workspacePath }: WorkspaceFile
): Promise<KeptAttachment> {
	const file = await workspaceFileToSend(dependencies, requesterEmail, workspacePath);
	return keptFromTheComputer(dependencies, { ...file, filename, contentType });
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

export async function takeFileIntoWorkspace(
	dependencies: FileTransferDependencies,
	requesterEmail: string,
	body: Record<string, unknown>
): Promise<Answered> {
	const path = text(body, 'path');
	const directoryPath = text(body, 'directoryPath').replace(/\/+$/, '');
	if (!path || !directoryPath.startsWith('/')) return refused(400, 'a file is taken into the workspace by its path, into a directory');
	const take = async (progress: TransferProgress) => {
		const file = await fileToSend(dependencies, requesterEmail, path);
		const name = await nameFreeIn(dependencies, requesterEmail, directoryPath, leafNameOfASentFile(file.filename));
		const write = { requester: requesterEmail, path: `${directoryPath}/${name}` };
		return { file: await writtenFrom(dependencies, write, file.source, file.sizeBytes, progress) };
	};
	return dependencies.asks.ask(keyOf('workspace file', requesterEmail, path, directoryPath), take, uploadRememberedMilliseconds);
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

export type FileToSend = KeptFile & { path: string; source: RangedSource; access?: StoreAccess };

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

export const sentFileReferences = { workspace: workspaceFileToSend, upload: uploadToSend };

export function referenceOf(path: string): keyof typeof sentFileReferences {
	return namesTheWorkspace(path) ? 'workspace' : 'upload';
}

export async function fileToSend(dependencies: FileTransferDependencies, senderEmail: string, path: string, largestBytes?: number): Promise<FileToSend> {
	const file = await sentFileReferences[referenceOf(path)](dependencies, senderEmail, path);
	if (largestBytes !== undefined && file.sizeBytes > largestBytes) {
		throw new TransferFailed(413, `${file.filename} is ${file.sizeBytes} bytes, more than the ${largestBytes} where it is sent takes`);
	}
	return file;
}

async function workspaceFileToSend(dependencies: FileTransferDependencies, senderEmail: string, path: string): Promise<FileToSend> {
	const filename = leafNameOfASentFile(path);
	const source = workspaceSourceOf(dependencies, senderEmail, path);
	const sizeBytes = await sizeReadableBy(source);
	return { path, filename, contentType: contentTypeOfName(filename), sizeBytes, source };
}

async function sizeReadableBy(source: RangedSource): Promise<number> {
	const first = await source('bytes=0-0');
	if (!first.ok && first.status !== 416) throw await refusalOf(first);
	await first.body?.cancel();
	return totalBytesOf(first);
}

async function uploadToSend(dependencies: FileTransferDependencies, senderEmail: string, path: string): Promise<FileToSend> {
	const access = dependencies.memberAccess(senderEmail);
	const kept = await keptFileOf(access, path);
	if (!kept) throw new TransferFailed(404, `${path} is no longer among the files ${senderEmail} uploaded; attach it again`);
	return { ...kept, path, filename: kept.filename || leafNameOfASentFile(path), source: storeRangeReader(access, path), access };
}

export async function readToSend(
	dependencies: FileTransferDependencies,
	senderEmail: string,
	path: string,
	largestBytes?: number
): Promise<FileToSend & { body: ReadableStream<Uint8Array> }> {
	const file = await fileToSend(dependencies, senderEmail, path, largestBytes);
	return { ...file, body: await wholeBodyOf(await file.source('bytes=0-')) };
}

export async function openToSend(dependencies: FileTransferDependencies, senderEmail: string, path: string): Promise<OpenedToSend> {
	const { filename, contentType, sizeBytes, access } = await fileToSend(dependencies, senderEmail, path);
	const address = access
		? await signedReadURL(access, path, readableForSeconds)
		: (await openedWorkspaceFile(dependencies, senderEmail, path, () => undefined)).address;
	return { filename, contentType, sizeBytes, address };
}

type SentAs = { actor?: ActorCredential; filename?: string; staysUploaded?: boolean };

export async function keepInTheMessenger(
	dependencies: FileTransferDependencies,
	senderEmail: string,
	path: string,
	{ actor, filename, staysUploaded }: SentAs = {}
): Promise<KeptAttachment> {
	const file = await fileToSend(dependencies, senderEmail, path);
	const named = { ...file, filename: filename || file.filename };
	if (!file.access) return keptFromTheComputer(dependencies, named, actor);
	const sourceURL = await signedReadURL(file.access, path, readableForSeconds);
	return keptInTheMessenger(dependencies, { object: path, staysUploaded, sourceURL, filename: named.filename, contentType: file.contentType }, actor);
}

async function keptFromTheComputer(dependencies: FileTransferDependencies, file: FileToSend, actor?: ActorCredential): Promise<KeptAttachment> {
	const lent = dependencies.lendToTheMessenger(file.source);
	try {
		return await keptInTheMessenger(dependencies, { sourceURL: lent.sourceURL, filename: file.filename, contentType: file.contentType }, actor);
	} finally {
		lent.release();
	}
}
