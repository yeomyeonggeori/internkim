// The two messengers a company might be on, standing in as recorders. Neither
// delivers anything; both remember exactly what they were asked to deliver,
// which is the whole question — a message sent to the wrong one arrives
// somewhere real and looks like a success.

import { MalformedRequest, parsePersonRequest, parseMediaSource, requireMediaSource } from '../../../.dependency/blueclaw/chatd/src/personal/parse';
import { carriesServiceToken } from '../../../.dependency/blueclaw/chatd/src/service-credential';
import type { CredentialRequirement, KeptMedia } from '../../../.dependency/blueclaw/chatd/src/personal/gateway';
import { messengerIdentityCredentialKind } from '../../src/lib/server/public-api/catalog/credential';
import {
	parseDirectMessageOpenRequest,
	parseDirectMessageSendRequest,
	parseMessagePostRequest,
	parseReplySendRequest
} from '../../../.dependency/blueclaw/chatd/src/outbound-parse';

export type RecordedCall = { path: string; body: unknown };

type RecordedMedia = { bytes: ArrayBuffer; contentType: string };

export type ARecordingMessenger = {
	url: string;
	calls: RecordedCall[];
	pathsCalled: () => string[];
	stop: () => void;
};

async function bodyOf(request: Request): Promise<unknown> {
	const text = await request.text();
	if (!text) return null;
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

const chatdRequestParsers: Partial<Record<string, (body: unknown) => unknown>> = {
	'dm.open': parseDirectMessageOpenRequest,
	'dm.send': parseDirectMessageSendRequest,
	'message.post': parseMessagePostRequest,
	'reply.send': parseReplySendRequest
};

function refusalFromChatd(capability: string, body: unknown): string | null {
	const parse = chatdRequestParsers[capability];
	if (!parse) return null;
	try {
		parse(body);
		return null;
	} catch (error) {
		if (error instanceof Error) return error.message;
		throw error;
	}
}

function mediaSourceNamedBy(capability: string, body: unknown): ReturnType<typeof parseMediaSource> {
	if (capability === 'agent.media.upload') return parseMediaSource(body);
	const request = parsePersonRequest(body);
	if (request.actor.kind !== messengerIdentityCredentialKind) {
		throw new Error(`buzz needs a ${messengerIdentityCredentialKind} credential, not ${request.actor.kind}`);
	}
	return requireMediaSource(request);
}

async function keepUploadedMedia(capability: string, body: unknown, connectorURL: string, media: Map<string, RecordedMedia>): Promise<Response> {
	try {
		const source = mediaSourceNamedBy(capability, body);
		const response = await fetch(source.url);
		if (!response.ok) return new Response(await response.text(), { status: response.status });
		const bytes = await response.arrayBuffer();
		const digest = new Bun.CryptoHasher('sha256').update(new Uint8Array(bytes)).digest('hex');
		const mediaPath = `/media/${digest}`;
		media.set(mediaPath, { bytes, contentType: source.contentType });
		const keptMedia: KeptMedia = {
			address: `${connectorURL}${mediaPath}`, digest, sourceDigest: digest,
			sizeBytes: bytes.byteLength, contentType: source.contentType
		};
		return Response.json({ media: keptMedia });
	} catch (error) {
		if (error instanceof MalformedRequest) return Response.json({ error: error.message }, { status: 400 });
		throw error;
	}
}

export function aConnectorNobodyRuns(serviceToken: string): ARecordingMessenger {
	const calls: RecordedCall[] = [];
	const media = new Map<string, RecordedMedia>();
	const server = Bun.serve({
		port: 0,
		fetch: async (request): Promise<Response> => {
			const path = new URL(request.url).pathname;
			const body = await bodyOf(request);
			calls.push({ path, body });
			if (path === '/health' || path === '/healthz') return new Response('ok');
			if (path.startsWith('/v1/platform/') && !carriesServiceToken(request, serviceToken)) {
				return Response.json({ error: 'chatd answers only the host services that hold its service token' }, { status: 401 });
			}
			const kept = media.get(path);
			if (kept) return new Response(kept.bytes, { headers: { 'Content-Type': kept.contentType } });
			const capability = path.split('/')[4] ?? '';
			const refusal = refusalFromChatd(capability, body);
			if (refusal) return Response.json({ error: refusal }, { status: 400 });
			if (capability === 'person.credential.requirement') {
				const requirement: CredentialRequirement = {
					kind: 'secret', credentialKind: messengerIdentityCredentialKind,
					fields: [{ name: 'secret', label: 'Sample messenger secret', isSecret: true }]
				};
				return Response.json(requirement);
			}
			if (capability === 'person.media.upload' || capability === 'agent.media.upload') {
				return keepUploadedMedia(capability, body, `http://127.0.0.1:${server.port}`, media);
			}
			if (capability === 'dm.open') {
				return Response.json({ conversationID: 'buzz:direct-nobody-runs', replyTargetID: 'buzz:direct-nobody-runs' });
			}
			return Response.json({ channelID: 'channel-nobody-runs', messageID: `message-${calls.length}`, dispatchID: `message-${calls.length}` });
		}
	});
	return {
		url: `http://127.0.0.1:${server.port}`,
		calls,
		pathsCalled: () => calls.map((call) => call.path),
		stop: () => server.stop(true)
	};
}

export function aMessengerNobodyRuns(): ARecordingMessenger {
	const calls: RecordedCall[] = [];
	const server = Bun.serve({
		port: 0,
		fetch: async (request) => {
			const path = new URL(request.url).pathname;
			calls.push({ path, body: await bodyOf(request) });
			if (path === '/api/v4/users/login') {
				return new Response(JSON.stringify({ id: 'bot-nobody-runs', is_bot: true }), {
					headers: { Token: 'token-nobody-runs', 'Content-Type': 'application/json' }
				});
			}
			if (path === '/api/v4/users/me') {
				return Response.json({ id: 'bot-nobody-runs', username: 'internkim', is_bot: true });
			}
			if (path === '/api/v4/channels/direct') return Response.json({ id: 'direct-nobody-runs' });
			if (path === '/api/v4/posts') return Response.json({ id: `post-${calls.length}` });
			return Response.json({});
		}
	});
	return {
		url: `http://127.0.0.1:${server.port}`,
		calls,
		pathsCalled: () => calls.map((call) => call.path),
		stop: () => server.stop(true)
	};
}

export function postsDelivered(messenger: ARecordingMessenger): RecordedCall[] {
	return messenger.calls.filter((call) => call.path === '/api/v4/posts');
}

export function directMessagesDelivered(connector: ARecordingMessenger): RecordedCall[] {
	return connector.calls.filter((call) => /^\/v1\/platform\/[^/]+\/dm\./.test(call.path));
}

export function messagesPostedTo(connector: ARecordingMessenger, conversationID: string): string[] {
	return postsTo(connector, conversationID).map((post) => (typeof post.message === 'string' ? post.message : ''));
}

export function postsTo(connector: ARecordingMessenger, conversationID: string): Record<string, unknown>[] {
	const posted: Record<string, unknown>[] = [];
	for (const call of connector.calls) {
		if (typeof call.body !== 'object' || call.body === null) continue;
		const document = call.body as Record<string, unknown>;
		if (threadPostedIn(call.path, document) === conversationID) posted.push(document);
	}
	return posted;
}

function threadPostedIn(path: string, document: Record<string, unknown>): unknown {
	if (path.endsWith('/message.post')) return document.threadID;
	if (path.endsWith('/reply.send')) return document.replyTargetID;
	return undefined;
}

export function platformOf(call: RecordedCall): string {
	return call.path.split('/')[3] ?? '';
}
