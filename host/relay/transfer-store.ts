import { assetBucket } from '../../web/src/lib/file-store/address';
import {
	putInStore,
	storeHeaders,
	storeURL,
	TransferFailed,
	uploadChunkBytes,
	type StoreAccess,
	type TransferProgress
} from '../../web/src/lib/file-store/store';

const contentRangePattern = /^bytes (?:\d+-\d+|\*)\/(\d+)$/;

export type RangedSource = (rangeHeader: string) => Promise<Response>;

export type Range = { bytes: Uint8Array<ArrayBuffer>; totalBytes: number; lastModified: string };

export async function* rangesOf(source: RangedSource): AsyncGenerator<Range> {
	const first = await rangeFrom(source, 0);
	let firstByte = 0;
	let reading: Promise<Range> | null = Promise.resolve(first);
	while (reading) {
		const range: Range = await reading;
		if (range.totalBytes !== first.totalBytes || range.lastModified !== first.lastModified) throw changedWhileItWasRead();
		firstByte += range.bytes.byteLength;
		reading = firstByte < first.totalBytes ? rangeFrom(source, firstByte) : null;
		reading?.catch(() => undefined);
		if (range.bytes.byteLength > 0) yield range;
	}
}

export async function rangeFrom(source: RangedSource, firstByte: number): Promise<Range> {
	const response = await source(`bytes=${firstByte}-${firstByte + uploadChunkBytes - 1}`);
	if (response.status === 416 && firstByte === 0) return { bytes: new Uint8Array(0), totalBytes: 0, lastModified: '' };
	if (response.status === 416) throw changedWhileItWasRead();
	if (response.status === 200) return wholeBodyWithinOneRange(response);
	if (response.status !== 206) throw await refusalOf(response);
	const totalBytes = totalBytesOf(response);
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength === 0) throw new TransferFailed(502, `the source stopped at byte ${firstByte} of ${totalBytes}`);
	return { bytes, totalBytes, lastModified: lastModifiedOf(response) };
}

function changedWhileItWasRead(): TransferFailed {
	return new TransferFailed(409, 'the file changed while it was being read; open it again');
}

export async function digestOfWhole(first: Range, source: RangedSource): Promise<string> {
	const hasher = new Bun.CryptoHasher('sha256').update(first.bytes);
	const rest = await source(`bytes=${first.bytes.byteLength}-`);
	if (rest.status !== 206 && rest.status !== 416) throw await refusalOf(rest);
	let readBytes = first.bytes.byteLength;
	for await (const piece of rest.body ?? []) {
		hasher.update(piece);
		readBytes += piece.byteLength;
	}
	if (readBytes !== first.totalBytes || lastModifiedOf(rest) !== first.lastModified) throw changedWhileItWasRead();
	return hasher.digest('hex');
}

function lastModifiedOf(response: Response): string {
	return response.headers.get('last-modified') ?? '';
}

export function digestOfBytes(bytes: Uint8Array): string {
	return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
}

export function sourceOfBytes(bytes: Uint8Array<ArrayBuffer>): RangedSource {
	return async (rangeHeader) => {
		const [firstByte = 0, lastByte = 0] = rangeHeader.replace('bytes=', '').split('-').map(Number);
		if (firstByte >= bytes.byteLength) return new Response(null, { status: 416 });
		return new Response(bytes.slice(firstByte, lastByte + 1), {
			status: 206,
			headers: { 'content-range': `bytes ${firstByte}-${Math.min(lastByte, bytes.byteLength - 1)}/${bytes.byteLength}` }
		});
	};
}

async function wholeBodyWithinOneRange(response: Response): Promise<Range> {
	const declared = Number(response.headers.get('content-length') ?? '0');
	if (declared > uploadChunkBytes) {
		throw new TransferFailed(502, `the source ignored the range asked of it and offered ${declared} bytes at once`);
	}
	const bytes = new Uint8Array(await response.arrayBuffer());
	return { bytes, totalBytes: bytes.byteLength, lastModified: lastModifiedOf(response) };
}

export function totalBytesOf(response: Response): number {
	const matched = contentRangePattern.exec(response.headers.get('content-range') ?? '');
	if (!matched) throw new TransferFailed(502, 'the source answered a range without saying how large the file is');
	return Number(matched[1]);
}

export async function refusalOf(response: Response): Promise<TransferFailed> {
	const said = (await response.text().catch(() => '')).trim();
	return new TransferFailed(response.status, errorNamedIn(said) || said.slice(0, 300) || `the source answered ${response.status}`);
}

function errorNamedIn(said: string): string {
	try {
		const answer: unknown = JSON.parse(said);
		return typeof answer === 'object' && answer !== null && 'error' in answer ? String(answer.error) : '';
	} catch {
		return '';
	}
}

export async function copyIntoStore(
	access: StoreAccess,
	path: string,
	contentType: string,
	source: RangedSource,
	options: { onProgress?: TransferProgress; expectedDigest?: string } = {}
): Promise<{ sizeBytes: number }> {
	const ranges = rangesOf(source);
	const first = await ranges.next();
	const totalBytes = first.done ? 0 : first.value.totalBytes;
	const firstBytes = first.done ? new Uint8Array(0) : first.value.bytes;
	const chunks = withItsDigestRead(exactChunksOf(firstBytes, ranges), options.expectedDigest);
	await putInStore(access, path, { contentType, totalBytes, chunks }, options.onProgress);
	return { sizeBytes: totalBytes };
}

async function* withItsDigestRead(
	chunks: AsyncGenerator<Uint8Array<ArrayBuffer>>,
	expectedDigest: string | undefined
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
	const hasher = new Bun.CryptoHasher('sha256');
	let held: Uint8Array<ArrayBuffer> | null = null;
	for await (const chunk of chunks) {
		if (held) yield held;
		hasher.update(chunk);
		held = chunk;
	}
	if (expectedDigest) refuseUnlessTheDigestIs(expectedDigest, hasher.digest('hex'));
	if (held) yield held;
}

function refuseUnlessTheDigestIs(expectedDigest: string, digest: string): void {
	if (digest === expectedDigest) return;
	throw new TransferFailed(422, `the file read as ${digest}, not the ${expectedDigest} it was asked for by`);
}

async function* exactChunksOf(first: Uint8Array<ArrayBuffer>, rest: AsyncGenerator<Range>): AsyncGenerator<Uint8Array<ArrayBuffer>> {
	let pending = first;
	for await (const range of rest) {
		pending = joined(pending, range.bytes);
		while (pending.byteLength >= uploadChunkBytes) {
			yield pending.subarray(0, uploadChunkBytes);
			pending = pending.slice(uploadChunkBytes);
		}
	}
	if (pending.byteLength > 0) yield pending;
}

function joined(first: Uint8Array<ArrayBuffer>, second: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
	if (first.byteLength === 0) return second;
	const both = new Uint8Array(first.byteLength + second.byteLength);
	both.set(first);
	both.set(second, first.byteLength);
	return both;
}

export function storeRangeReader(access: StoreAccess, path: string): RangedSource {
	return async (rangeHeader) =>
		fetch(storeURL(access, `object/authenticated/${assetBucket}/${path}`), {
			headers: { ...(await storeHeaders(access)), Range: rangeHeader }
		});
}

async function askTheStore(access: StoreAccess, method: string, endpoint: string, body: unknown): Promise<Response> {
	return fetch(storeURL(access, endpoint), {
		method,
		headers: { ...(await storeHeaders(access)), 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
}

export async function signedReadURL(access: StoreAccess, path: string, expiresInSeconds: number): Promise<string> {
	const response = await askTheStore(access, 'POST', `object/sign/${assetBucket}/${path}`, { expiresIn: expiresInSeconds });
	const signed = (await response.json().catch(() => null)) as { signedURL?: unknown } | null;
	if (!response.ok || typeof signed?.signedURL !== 'string') {
		throw new TransferFailed(response.status === 400 ? 404 : response.status, `the store holds nothing at ${path} this member may read`);
	}
	return storeURL(access, signed.signedURL.replace(/^\//, ''));
}

export async function signedUploadURL(access: StoreAccess, path: string): Promise<string> {
	const response = await askTheStore(access, 'POST', `object/upload/sign/${assetBucket}/${path}`, {});
	const signed = (await response.json().catch(() => null)) as { url?: unknown } | null;
	if (!response.ok || typeof signed?.url !== 'string') {
		throw new TransferFailed(response.status, `the store would not sign an upload to ${path}`);
	}
	return storeURL(access, signed.url.replace(/^\//, ''));
}

type StoreRelocation = (access: StoreAccess, sourcePath: string, destinationPath: string) => Promise<void>;

function relocationBy(verb: 'move' | 'copy'): StoreRelocation {
	return async (access, sourcePath, destinationPath) => {
		const response = await askTheStore(access, 'POST', `object/${verb}`, {
			bucketId: assetBucket,
			sourceKey: sourcePath,
			destinationKey: destinationPath
		});
		if (response.ok) return;
		throw new TransferFailed(response.status, `the store would not ${verb} ${sourcePath} to ${destinationPath}: ${await response.text()}`);
	};
}

export const moveWithinStore = relocationBy('move');

export const copyWithinStore = relocationBy('copy');

export async function removeFromStore(access: StoreAccess, path: string): Promise<void> {
	const response = await askTheStore(access, 'DELETE', `object/${assetBucket}`, { prefixes: [path] });
	if (!response.ok) throw new TransferFailed(response.status, `the store would not let go of ${path}`);
}

export async function wholeBodyOf(response: Response): Promise<ReadableStream<Uint8Array>> {
	if (response.status === 416) return new Blob([]).stream();
	if (!response.ok || !response.body) throw await refusalOf(response);
	return response.body;
}

export function storeRangesAsStream(source: RangedSource, onProgress?: TransferProgress): ReadableStream<Uint8Array<ArrayBuffer>> {
	const ranges = rangesOf(source);
	let copiedBytes = 0;
	return new ReadableStream<Uint8Array<ArrayBuffer>>({
		async pull(controller) {
			const next = await ranges.next();
			if (next.done) return controller.close();
			copiedBytes += next.value.bytes.byteLength;
			onProgress?.(copiedBytes, next.value.totalBytes);
			controller.enqueue(next.value.bytes);
		}
	});
}
