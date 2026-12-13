import {
	messengerHTTPCapability,
	messengerMediaHeadCapability,
	messengerMediaStageCapability,
	messengerMediaWriteCapability
} from '../../workers/connection-gateway/src/host-protocol';
import { base64Of, bytesOfBase64 } from '../../workers/connection-gateway/src/base64';
import { digestPattern, newFilePath } from '../../web/src/lib/file-store/address';
import type { StoreAccess } from '../../web/src/lib/file-store/store';
import { digestInURL, type MessengerCopies } from './messenger-copies';
import {
	keptSizeOf,
	removeFromStore,
	signedReadURL,
	signedUploadURL,
	storeRangeReader,
	storeRangesAsStream,
	type RangedSource
} from './transfer-store';

export const messengerCapabilities = new Set([
	messengerHTTPCapability,
	messengerMediaHeadCapability,
	messengerMediaStageCapability,
	messengerMediaWriteCapability
]);

const copyAddressReadableSeconds = 60;
const copyWaitMilliseconds = 50_000;

export type MediaReaderOf = (requesterKey: string, mediaURL: string) => Promise<RangedSource | null>;

export type MessengerStore = {
	companyID: string;
	access: StoreAccess;
	copies: MessengerCopies;
	readerOf: MediaReaderOf;
	copyWaitMilliseconds?: number;
};

export type MessengerAnswer = { status: number; body: unknown };

type RelayRequest = {
	method: string;
	path: string;
	host: string;
	headers: Record<string, string>;
	bodyBase64: string;
	stagedPath: string;
};

const methodsThatCarryNoBody = new Set(['GET', 'HEAD', 'OPTIONS']);
const fileIDPattern = /^[0-9a-f-]{36}$/;
const nostrAuthorizationPrefix = 'Nostr ';

export class MessengerRelay {
	constructor(
		private readonly relayURL: string,
		private readonly store: MessengerStore
	) {}

	async serve(capability: string, body: Record<string, unknown>): Promise<MessengerAnswer> {
		const request = relayRequestOf(body);
		if (!request) return refused(400, `${capability} names a method, a path starting with / and the host the app dialled`);
		if (capability === messengerHTTPCapability) return this.relayHTTP(request);
		if (capability === messengerMediaHeadCapability) return this.headMedia(request);
		if (capability === messengerMediaStageCapability) return this.stageMedia();
		if (capability === messengerMediaWriteCapability) return this.writeMedia(request);
		return refused(404, `the messenger relay has nothing called ${capability}`);
	}

	private async relayHTTP(request: RelayRequest): Promise<MessengerAnswer> {
		const body = methodsThatCarryNoBody.has(request.method) ? undefined : bytesOfBase64(request.bodyBase64);
		return answerOf(await this.askTheRelay(request, { method: request.method, body }));
	}

	private async stageMedia(): Promise<MessengerAnswer> {
		const stagedPath = newFilePath(this.store.companyID);
		const uploadURL = await signedUploadURL(this.store.access, stagedPath);
		return { status: 200, body: { headers: {}, bodyBase64: '', uploadURL, stagedPath } };
	}

	private async headMedia(request: RelayRequest): Promise<MessengerAnswer> {
		const digest = digestInURL(`https://${request.host}${request.path}`);
		if (request.method === 'HEAD' || !digest) return answerOf(await this.askTheRelay(request, { method: 'HEAD' }));
		const path = `/media/${digest}`;
		const response = await this.askTheRelay({ ...request, path }, { method: 'HEAD' });
		const answer = await answerOf(response);
		if (!response.ok) return answer;
		const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
		const mediaURL = `https://${request.host}${path}`;
		const copyPath = await this.pathOfTheCopy({ digest, contentType, mediaURL, requesterKey: requesterKeyOf(request.headers) });
		if (!copyPath) return refused(503, 'the company computer is still copying this file; ask for it again in a moment');
		const objectURL = await signedReadURL(this.store.access, copyPath, copyAddressReadableSeconds);
		return { ...answer, body: { ...answer.body, objectURL } };
	}

	private async pathOfTheCopy(asked: { digest: string; contentType: string; mediaURL: string; requesterKey: string }): Promise<string | null> {
		const { copies, readerOf } = this.store;
		const kept = await copies.keptCopyOf(asked.digest);
		if (kept) return kept.path;
		const source: RangedSource = async (rangeHeader) => {
			const reader = await readerOf(asked.requesterKey, asked.mediaURL);
			return reader ? reader(rangeHeader) : new Response('the company holds no messenger key for whoever asked', { status: 403 });
		};
		const filled = copies.filled({ digest: asked.digest, contentType: asked.contentType, source }).then((copy) => copy.path);
		return Promise.race([filled, waited(this.store.copyWaitMilliseconds ?? copyWaitMilliseconds)]);
	}

	private async writeMedia(request: RelayRequest): Promise<MessengerAnswer> {
		if (!this.isStagingPath(request.stagedPath)) return refused(400, 'an upload names the place it was staged');
		const sizeBytes = await keptSizeOf(this.store.access, request.stagedPath);
		if (sizeBytes === null) return refused(404, 'nothing was staged for this upload');
		const hasher = new Bun.CryptoHasher('sha256');
		const staged = storeRangesAsStream(storeRangeReader(this.store.access, request.stagedPath)).pipeThrough(hashedAsItPasses(hasher));
		const headers = { ...request.headers, 'content-length': String(sizeBytes) };
		let acceptedDigest = '';
		try {
			const response = await this.askTheRelay({ ...request, headers }, { method: 'PUT', body: staged });
			const answer = await answerOf(response);
			const digest = response.ok ? digestTheRelayAccepted(answer.body.bodyBase64) : '';
			if (digest === hasher.digest('hex')) acceptedDigest = digest;
			return answer;
		} finally {
			if (acceptedDigest) await this.store.copies.keepStored(request.stagedPath, acceptedDigest);
			else await removeFromStore(this.store.access, request.stagedPath);
		}
	}

	private isStagingPath(path: string): boolean {
		const directory = `${this.store.companyID}/file/`;
		return path.startsWith(directory) && fileIDPattern.test(path.slice(directory.length));
	}

	private askTheRelay(request: RelayRequest, init: { method: string; body?: BodyInit }): Promise<Response> {
		return fetch(`${this.relayURL.replace(/\/+$/, '')}${request.path}`, {
			...init,
			headers: { ...request.headers, Host: request.host },
			redirect: 'manual'
		});
	}
}

function relayRequestOf(body: Record<string, unknown>): RelayRequest | null {
	const { method, path, host, headers, bodyBase64, stagedPath } = body;
	if (typeof method !== 'string' || method === '') return null;
	if (typeof path !== 'string' || !path.startsWith('/')) return null;
	if (typeof host !== 'string' || host === '') return null;
	return {
		method: method.toUpperCase(),
		path,
		host,
		headers: stringRecordOf(headers),
		bodyBase64: typeof bodyBase64 === 'string' ? bodyBase64 : '',
		stagedPath: typeof stagedPath === 'string' ? stagedPath : ''
	};
}

function stringRecordOf(value: unknown): Record<string, string> {
	if (typeof value !== 'object' || value === null) return {};
	return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

function waited(milliseconds: number): Promise<null> {
	return new Promise((resolve) => setTimeout(() => resolve(null), milliseconds));
}

type RelayAnswer = { status: number; body: { headers: Record<string, string>; bodyBase64: string } };

async function answerOf(response: Response): Promise<RelayAnswer> {
	const body = base64Of(new Uint8Array(await response.arrayBuffer()));
	return { status: response.status, body: { headers: headersOf(response.headers), bodyBase64: body } };
}

function hashedAsItPasses(hasher: Bun.CryptoHasher): TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>> {
	return new TransformStream({
		transform(chunk, controller) {
			hasher.update(chunk);
			controller.enqueue(chunk);
		}
	});
}

function digestTheRelayAccepted(bodyBase64: string): string {
	const descriptor = parsedJSON(new TextDecoder().decode(bytesOfBase64(bodyBase64)));
	if (typeof descriptor !== 'object' || descriptor === null || !('sha256' in descriptor)) return '';
	const digest = descriptor.sha256;
	return typeof digest === 'string' && digestPattern.test(digest) ? digest : '';
}

function parsedJSON(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

function requesterKeyOf(headers: Record<string, string>): string {
	const authorization = headers.authorization ?? '';
	if (!authorization.startsWith(nostrAuthorizationPrefix)) return '';
	const event = parsedJSON(Buffer.from(authorization.slice(nostrAuthorizationPrefix.length), 'base64').toString('utf8'));
	if (typeof event !== 'object' || event === null || !('pubkey' in event)) return '';
	const key = event.pubkey;
	return typeof key === 'string' && digestPattern.test(key) ? key : '';
}

function headersOf(headers: Headers): Record<string, string> {
	const record: Record<string, string> = {};
	headers.forEach((value, name) => {
		record[name] = value;
	});
	return record;
}

function refused(status: number, reason: string): MessengerAnswer {
	return { status, body: { error: reason } };
}
