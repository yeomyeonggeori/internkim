import { afterEach, describe, expect, test } from 'bun:test';
import { chunksOf, putInStore, refusalOf, uploadChunkBytes, type TransferProgress } from '$lib/file-store/store';

const realFetch = globalThis.fetch;
const access = { projectURL: 'https://company.supabase.test', apiKey: 'publishable', accessToken: async () => 'member-token' };
const path = 'company-1/person/member-1/upload/1f0e';

function putting(content: Blob, onProgress?: TransferProgress) {
	return putInStore(access, path, { contentType: 'video/mp4', totalBytes: content.size, chunks: chunksOf(content) }, onProgress);
}

afterEach(() => {
	globalThis.fetch = realFetch;
});

type Seen = { method: string; offset: string | null; sizeBytes: number; authorization: string | null; metadata: string | null };

function storeThatDropsOnce(dropAtOffset: number): Seen[] {
	const seen: Seen[] = [];
	let storedBytes = 0;
	let hasDropped = false;
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const headers = new Headers(init?.headers);
		const method = init?.method ?? 'GET';
		const body = init?.body instanceof Blob ? init.body : null;
		seen.push({
			method,
			offset: headers.get('upload-offset'),
			sizeBytes: body?.size ?? 0,
			authorization: headers.get('authorization'),
			metadata: headers.get('upload-metadata')
		});
		if (method === 'POST') {
			storedBytes = body?.size ?? 0;
			return new Response(null, { status: 201, headers: { location: '/storage/v1/upload/resumable/abc' } });
		}
		if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'upload-offset': String(storedBytes) } });
		if (!hasDropped && Number(headers.get('upload-offset')) === dropAtOffset) {
			hasDropped = true;
			throw new TypeError('network connection was lost');
		}
		storedBytes = Number(headers.get('upload-offset')) + (body?.size ?? 0);
		expect(String(input)).toBe('https://company.supabase.test/storage/v1/upload/resumable/abc');
		return new Response(null, { status: 204, headers: { 'upload-offset': String(storedBytes) } });
	}) as typeof fetch;
	return seen;
}

describe('a file put in the store', () => {
	test('goes up in chunks the store accepts, and picks up where a dropped one left off', async () => {
		const seen = storeThatDropsOnce(uploadChunkBytes);
		const file = new Blob([new Uint8Array(2 * uploadChunkBytes + 1000)]);
		const progress: number[] = [];

		expect(await putting(file, (sent) => progress.push(sent))).toBe('put');

		const sent = seen.filter((one) => one.method !== 'HEAD');
		expect(sent.map((one) => [one.offset, one.sizeBytes])).toEqual([
			[null, uploadChunkBytes],
			[String(uploadChunkBytes), uploadChunkBytes],
			[String(uploadChunkBytes), uploadChunkBytes],
			[String(2 * uploadChunkBytes), 1000]
		]);
		expect(seen.some((one) => one.method === 'HEAD')).toBe(true);
		expect(progress).toEqual([uploadChunkBytes, 2 * uploadChunkBytes, 2 * uploadChunkBytes + 1000]);
		expect(seen.every((one) => one.authorization === 'Bearer member-token')).toBe(true);
		expect(atob(String(seen[0]?.metadata?.split(',')[1]?.split(' ')[1]))).toBe(path);
	});

	test('a chunk the store refuses is reported with the store\'s own reason, not sent again, and given up', async () => {
		const methods: string[] = [];
		globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			const method = init?.method ?? 'GET';
			methods.push(method);
			if (method === 'POST') return new Response(null, { status: 201, headers: { location: '/storage/v1/upload/resumable/abc' } });
			return Response.json({ message: 'new row violates row-level security policy' }, { status: 403 });
		}) as typeof fetch;

		const failure = await putting(new Blob([new Uint8Array(uploadChunkBytes + 1)])).catch((thrown: unknown) => thrown);

		expect(failure).toMatchObject({ status: 403 });
		expect(String(failure)).toContain('row-level security');
		expect(methods).toEqual(['POST', 'PATCH', 'DELETE']);
		expect(refusalOf(failure)).toBeUndefined();
	});

	test('one that fits a single chunk goes up in one request, sent again when the connection drops', async () => {
		const sent: { url: string; contentType: string | null; text: string }[] = [];
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			sent.push({ url: String(input), contentType: new Headers(init?.headers).get('content-type'), text: await new Response(init?.body).text() });
			if (sent.length === 1) throw new TypeError('network connection was lost');
			return Response.json({});
		}) as typeof fetch;
		const progress: number[] = [];

		expect(await putting(new Blob(['a short film']), (bytes) => progress.push(bytes))).toBe('put');

		const asked = { url: `https://company.supabase.test/storage/v1/object/asset/${path}`, contentType: 'video/mp4', text: 'a short film' };
		expect(sent).toEqual([asked, asked]);
		expect(progress).toEqual([12]);
	});

	test('a file over the store\'s size limit is refused as too large before any bytes are sent', async () => {
		const methods: string[] = [];
		globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			methods.push(init?.method ?? 'GET');
			return new Response('Maximum size exceeded\n', { status: 413 });
		}) as typeof fetch;

		const failure = await putting(new Blob([new Uint8Array(10)])).catch((thrown: unknown) => thrown);

		expect(refusalOf(failure)).toBe('size');
		expect(methods).toEqual(['POST']);
	});
});
