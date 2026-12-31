import { assetBucket, objectAddress } from './address';

// Supabase resumable uploads take 6 MiB at a time and no other chunk size
// (https://supabase.com/docs/guides/storage/uploads/resumable-uploads).
export const uploadChunkBytes = 6 * 1024 * 1024;

const tusVersion = '1.0.0';
const chunkContentType = 'application/offset+octet-stream';
const attemptsPerChunk = 3;
const refusalByStatus: Record<number, FileRefusal | undefined> = { 413: 'size', 415: 'type' };

export type FileRefusal = 'size' | 'type';

export type StoreAccess = {
	projectURL: string;
	apiKey: string;
	accessToken: () => Promise<string>;
};

export type TransferProgress = (copiedBytes: number, totalBytes: number) => void;

export type UploadChunk = Blob | Uint8Array<ArrayBuffer>;

export type StoredUpload = {
	contentType: string;
	totalBytes: number;
	chunks: AsyncIterable<UploadChunk> | Iterable<UploadChunk>;
	filename?: string;
};

export type KeptFile = { filename: string; contentType: string; sizeBytes: number };

export class TransferFailed extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
		this.name = 'TransferFailed';
	}
}

export function refusalOf(failure: unknown): FileRefusal | undefined {
	return failure instanceof TransferFailed ? refusalByStatus[failure.status] : undefined;
}

export function* chunksOf(content: Blob | Uint8Array<ArrayBuffer>): Generator<UploadChunk> {
	const totalBytes = sizeOf(content);
	for (let start = 0; start < totalBytes; start += uploadChunkBytes) yield content.slice(start, start + uploadChunkBytes);
}

export async function putInStore(
	access: StoreAccess,
	path: string,
	upload: StoredUpload,
	onProgress: TransferProgress = () => undefined
): Promise<'put' | 'already there'> {
	if (upload.totalBytes <= uploadChunkBytes) return putInOneRequest(access, path, upload, onProgress);
	let location: string | null = '';
	let offset = 0;
	try {
		for await (const chunk of upload.chunks) {
			if (location) await sendChunkRetrying(access, location, chunk, offset);
			else location = await openUpload(access, path, upload, chunk);
			if (!location) return 'already there';
			offset += sizeOf(chunk);
			onProgress(offset, upload.totalBytes);
		}
	} catch (failure) {
		if (location) await fetch(location, { method: 'DELETE', headers: await tusHeaders(access) }).catch(() => undefined);
		throw failure;
	}
	return 'put';
}

export async function storeHeaders(access: StoreAccess): Promise<Record<string, string>> {
	return { Authorization: `Bearer ${await access.accessToken()}`, apikey: access.apiKey };
}

export function storeURL(access: StoreAccess, endpoint: string): string {
	return `${access.projectURL.replace(/\/+$/, '')}/storage/v1/${endpoint}`;
}

function saysAlreadyThere(status: number, said: string): boolean {
	return status === 409 || said.includes('"409"') || said.toLowerCase().includes('already exists');
}

function sizeOf(content: UploadChunk): number {
	return content instanceof Blob ? content.size : content.byteLength;
}

async function tusHeaders(access: StoreAccess): Promise<Record<string, string>> {
	return { ...(await storeHeaders(access)), 'Tus-Resumable': tusVersion };
}

function encodedText(value: string): string {
	return btoa(String.fromCharCode(...new TextEncoder().encode(value)));
}

function userMetadataOf({ filename }: Pick<StoredUpload, 'filename'>): string {
	return encodedText(JSON.stringify(filename ? { filename } : {}));
}

export function uploadedNameHeader(filename: string): { name: string; value: string } {
	return { name: 'x-metadata', value: userMetadataOf({ filename }) };
}

function uploadMetadata(path: string, upload: StoredUpload): string {
	return [
		`bucketName ${encodedText(assetBucket)}`,
		`objectName ${encodedText(path)}`,
		`contentType ${encodedText(upload.contentType)}`,
		`metadata ${userMetadataOf(upload)}`
	].join(',');
}

async function openUpload(access: StoreAccess, path: string, upload: StoredUpload, firstChunk: UploadChunk): Promise<string | null> {
	const response = await answeredByTheStore(async () =>
		fetch(storeURL(access, 'upload/resumable'), {
			method: 'POST',
			headers: {
				...(await tusHeaders(access)),
				'Upload-Length': String(upload.totalBytes),
				'Upload-Metadata': uploadMetadata(path, upload),
				'Content-Type': chunkContentType,
				'x-upsert': 'false'
			},
			body: firstChunk
		})
	);
	const location = response.headers.get('location');
	if (response.status === 201 && location) return new URL(location, access.projectURL).toString();
	return nullWhenAlreadyThere(response, path, upload);
}

async function nullWhenAlreadyThere(response: Response, path: string, { totalBytes }: StoredUpload): Promise<null> {
	const said = await response.text();
	if (saysAlreadyThere(response.status, said)) return null;
	throw new TransferFailed(response.status, `the store would not take ${path} (${totalBytes} bytes): ${said.slice(0, 300)}`);
}

async function answeredByTheStore(ask: () => Promise<Response>): Promise<Response> {
	for (let attempt = 1; ; attempt += 1) {
		const response = await ask().catch((unreachable: unknown) => {
			if (attempt >= attemptsPerChunk) throw unreachable;
			return null;
		});
		if (response && (response.status < 500 || attempt >= attemptsPerChunk)) return response;
	}
}

async function sendChunkRetrying(access: StoreAccess, location: string, chunk: UploadChunk, offset: number): Promise<void> {
	let sentBytes = 0;
	for (let attempt = 1; ; attempt += 1) {
		try {
			return await sendChunk(access, location, chunk.slice(sentBytes), offset + sentBytes);
		} catch (failure) {
			if (attempt >= attemptsPerChunk || !isWorthRetrying(failure)) throw failure;
			const held = await offsetTheStoreHas(access, location).catch(() => {
				throw failure;
			});
			if (held < offset) throw failure;
			sentBytes = held - offset;
			if (sentBytes >= sizeOf(chunk)) return;
		}
	}
}

async function sendChunk(access: StoreAccess, location: string, chunk: UploadChunk, offset: number): Promise<void> {
	const response = await fetch(location, {
		method: 'PATCH',
		headers: { ...(await tusHeaders(access)), 'Upload-Offset': String(offset), 'Content-Type': chunkContentType },
		body: chunk
	});
	if (response.status === 204) return;
	const said = (await response.text()).slice(0, 300);
	throw new TransferFailed(response.status, `the store refused the bytes from ${offset}: ${said}`);
}

async function offsetTheStoreHas(access: StoreAccess, location: string): Promise<number> {
	const response = await fetch(location, { method: 'HEAD', headers: await tusHeaders(access) });
	const offset = Number(response.headers.get('upload-offset') ?? Number.NaN);
	if (!response.ok || !Number.isFinite(offset)) throw new TransferFailed(response.status, 'the store lost the upload it had started');
	return offset;
}

function isWorthRetrying(failure: unknown): boolean {
	return !(failure instanceof TransferFailed) || failure.status >= 500;
}

async function putInOneRequest(
	access: StoreAccess,
	path: string,
	upload: StoredUpload,
	onProgress: TransferProgress
): Promise<'put' | 'already there'> {
	const parts: UploadChunk[] = [];
	for await (const chunk of upload.chunks) parts.push(chunk);
	const body = new Blob(parts);
	const response = await answeredByTheStore(async () =>
		fetch(objectAddress(access.projectURL, path), {
			method: 'POST',
			headers: {
				...(await storeHeaders(access)),
				'Content-Type': upload.contentType,
				'x-upsert': 'false',
				'x-metadata': userMetadataOf(upload)
			},
			body
		})
	);
	if (!response.ok) return (await nullWhenAlreadyThere(response, path, upload)) ?? 'already there';
	onProgress(upload.totalBytes, upload.totalBytes);
	return 'put';
}

export async function keptFileOf(access: StoreAccess, path: string): Promise<KeptFile | null> {
	const response = await fetch(storeURL(access, `object/info/authenticated/${assetBucket}/${path}`), { headers: await storeHeaders(access) });
	if (!response.ok) return null;
	const info = (await response.json().catch(() => null)) as { size?: unknown; content_type?: unknown; metadata?: { filename?: unknown } } | null;
	if (typeof info?.size !== 'number') return null;
	return {
		sizeBytes: info.size,
		contentType: typeof info.content_type === 'string' ? info.content_type : 'application/octet-stream',
		filename: typeof info.metadata?.filename === 'string' ? info.metadata.filename : ''
	};
}
