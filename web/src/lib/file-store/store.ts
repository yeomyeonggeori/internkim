import { assetBucket, objectAddress } from './address';

// Supabase resumable uploads take 6 MiB at a time and no other chunk size
// (https://supabase.com/docs/guides/storage/uploads/resumable-uploads).
export const uploadChunkBytes = 6 * 1024 * 1024;

const tusVersion = '1.0.0';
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

export type StoredUpload = { contentType: string; totalBytes: number; chunks: AsyncIterable<UploadChunk> | Iterable<UploadChunk> };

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
	if (upload.totalBytes === 0) return putEmptyObject(access, path, upload.contentType);
	const location = await openUpload(access, path, upload.contentType, upload.totalBytes);
	if (!location) return 'already there';
	let offset = 0;
	try {
		for await (const chunk of upload.chunks) {
			await sendChunkRetrying(access, location, chunk, offset);
			offset += sizeOf(chunk);
			onProgress(offset, upload.totalBytes);
		}
	} catch (failure) {
		await fetch(location, { method: 'DELETE', headers: await tusHeaders(access) }).catch(() => undefined);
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

function uploadMetadata(path: string, contentType: string): string {
	const encoded = (value: string) => btoa(String.fromCharCode(...new TextEncoder().encode(value)));
	return `bucketName ${encoded(assetBucket)},objectName ${encoded(path)},contentType ${encoded(contentType)}`;
}

async function openUpload(access: StoreAccess, path: string, contentType: string, totalBytes: number): Promise<string | null> {
	const response = await fetch(storeURL(access, 'upload/resumable'), {
		method: 'POST',
		headers: {
			...(await tusHeaders(access)),
			'Upload-Length': String(totalBytes),
			'Upload-Metadata': uploadMetadata(path, contentType),
			'x-upsert': 'false'
		}
	});
	const location = response.headers.get('location');
	if (response.status === 201 && location) return new URL(location, access.projectURL).toString();
	const said = await response.text();
	if (saysAlreadyThere(response.status, said)) return null;
	throw new TransferFailed(response.status, `the store would not take ${path} (${totalBytes} bytes): ${said.slice(0, 300)}`);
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
		headers: { ...(await tusHeaders(access)), 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' },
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

async function putEmptyObject(access: StoreAccess, path: string, contentType: string): Promise<'put' | 'already there'> {
	const response = await fetch(objectAddress(access.projectURL, path), {
		method: 'POST',
		headers: { ...(await storeHeaders(access)), 'Content-Type': contentType, 'x-upsert': 'false' },
		body: new Uint8Array(0)
	});
	if (response.ok) return 'put';
	if (saysAlreadyThere(response.status, await response.text())) return 'already there';
	throw new TransferFailed(response.status, `the store would not keep ${path}`);
}
